// Copia toda la base de Postgres (Neon) a un archivo SQLite, para servir la tienda desde un servidor con disco.
// Sólo lee de Postgres: no cambia ni borra nada allá. Compara fila por fila antes de dar la copia por buena.
// Uso: MIGRAR_DESDE='postgres://…' npm run migrar -- /carpeta/samadhi.db
// (la variable no termina en DATABASE_URL a propósito: con ese nombre la tienda se conectaría a esa base).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';
import { decryptWith, encryptWith } from '../server/lib/cifrado.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const q = (name) => `"${name.replace(/"/g, '""')}"`;

// Mismos tipos que usa la tienda con Postgres (server/lib/pg-worker.js).
const types = { getTypeParser: (oid, format) => (oid === 20 || oid === 1700 ? Number : oid === 16 ? (v) => (v === 't' ? 1 : 0) : pg.types.getTypeParser(oid, format)) };

function rowHash(row, cols) {
  const h = createHash('sha256');
  for (const c of cols) {
    const v = row[c];
    if (v === null || v === undefined) h.update('n;');
    else if (v instanceof Uint8Array) h.update(`b${v.length};`).update(v);
    else { const s = typeof v === 'number' ? `d${v}` : `s${Buffer.byteLength(String(v))};${v}`; h.update(s + ';'); }
  }
  return h.digest('hex');
}

/**
 * Las claves de Mercado Pago y MiCorreo están cifradas con la dirección de la base vieja (server/lib/mp-keys.js).
 * Acá se pasan a la clave del servidor nuevo; si no, la tienda no podría cobrar al dejar Neon.
 */
function recipherKeys(db, url, log) {
  const setting = (key) => { const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key); return r ? JSON.parse(r.value) : null; };
  const stored = setting('_session_secret');
  const next = process.env.SESSION_SECRET?.trim() || stored;
  for (const [key, fields] of [['_mp_keys', ['accessToken', 'webhookSecret']], ['_correo_keys', ['apiPassword']]]) {
    const s = setting(key);
    if (!s) continue;
    for (const f of fields.filter((x) => s[x])) {
      const text = decryptWith([url, process.env.SESSION_SECRET?.trim(), stored].filter(Boolean), s[f]);
      if (text === null) { log(`ATENCIÓN: no se pudo leer ${key}.${f}. Hay que cargar esa clave de nuevo en el panel. ¿MIGRAR_DESDE es igual a la DATABASE_URL de Vercel?`); continue; }
      if (!next) throw new Error('Falta SESSION_SECRET para guardar las claves de cobro.');
      s[f] = encryptWith(next, text);
      log(`· ${key}.${f}: clave pasada al servidor nuevo`);
    }
    db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(JSON.stringify(s), key);
  }
}

/** Crea el archivo con las tablas de la tienda, vacías. */
function createSchema(file) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO_|LIBSQL_|DATABASE_URL|POSTGRES_|^MIGRAR_/.test(k)));
  // Con VERCEL la app no carga el catálogo inicial: acá sólo interesan las tablas.
  Object.assign(env, { VERCEL: '1', DB_FILE: file, SESSION_SECRET: 'migracion', ADMIN_EMAIL: '', ADMIN_PASSWORD: '' });
  const app = pathToFileURL(path.join(ROOT, 'server/app.js')).href;
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', `await import(${JSON.stringify(app)}); process.exit(0);`], { cwd: ROOT, env, stdio: ['ignore', 'ignore', 'inherit'] });
  if (r.status !== 0) throw new Error('No se pudieron crear las tablas del archivo nuevo.');
}

export async function migrar(url, target, { log = console.log } = {}) {
  const tmp = `${target}.copiando`;
  const clean = () => { for (const s of ['', '-wal', '-shm']) rmSync(tmp + s, { force: true }); };
  mkdirSync(path.dirname(target), { recursive: true });
  clean();
  createSchema(tmp);

  const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  const src = new pg.Client({ connectionString: url, ssl: isLocal ? false : { rejectUnauthorized: false }, connectionTimeoutMillis: 30000, types });
  let dst;
  try {
    await src.connect();
    dst = new DatabaseSync(tmp);
    // Todo sale del mismo instante, aunque entren pedidos mientras se copia.
    await src.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    dst.exec('PRAGMA foreign_keys = OFF; BEGIN');
    const local = dst.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((t) => t.name);
    for (const t of local) dst.exec(`DELETE FROM ${q(t)}`);

    const tables = (await src.query("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' ORDER BY 1")).rows.map((r) => r.name);
    if (!tables.includes('orders') || !tables.includes('products')) throw new Error('La base de origen no parece la de la tienda: faltan las tablas de pedidos y prendas.');
    const counts = {};
    for (const t of tables) {
      if (!local.includes(t)) throw new Error(`La tabla "${t}" está en Postgres y no en el archivo nuevo.`);
      const cols = (await src.query("SELECT column_name AS name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 ORDER BY ordinal_position", [t])).rows.map((r) => r.name);
      const known = dst.prepare(`PRAGMA table_info(${q(t)})`).all().map((c) => c.name);
      const missing = cols.filter((c) => !known.includes(c));
      if (missing.length) throw new Error(`Faltan columnas en "${t}": ${missing.join(', ')}.`);

      const insert = dst.prepare(`INSERT INTO ${q(t)}(${cols.map(q).join(', ')}) VALUES(${cols.map(() => '?').join(', ')})`);
      const expected = [];
      // De a pocas filas: las fotos están en la base y no entran todas juntas en memoria.
      await src.query(`DECLARE copia NO SCROLL CURSOR FOR SELECT ${cols.map(q).join(', ')} FROM ${q(t)}`);
      for (;;) {
        const { rows } = await src.query(`FETCH ${t === 'files' ? 10 : 500} FROM copia`);
        if (!rows.length) break;
        for (const row of rows) { insert.run(...cols.map((c) => row[c] ?? null)); expected.push(rowHash(row, cols)); }
      }
      await src.query('CLOSE copia');

      const got = [];
      for (const row of dst.prepare(`SELECT ${cols.map(q).join(', ')} FROM ${q(t)}`).iterate()) got.push(rowHash(row, cols));
      expected.sort(); got.sort();
      if (expected.length !== got.length || expected.some((h, i) => h !== got[i])) throw new Error(`La copia de "${t}" no quedó igual al original.`);
      counts[t] = got.length;
      log(`· ${t}: ${got.length} filas, iguales al original`);
    }
    await src.query('COMMIT');
    const broken = dst.prepare('PRAGMA foreign_key_check').all();
    if (broken.length) throw new Error(`Hay ${broken.length} filas que apuntan a datos que no existen (por ejemplo, en "${broken[0].table}").`);
    recipherKeys(dst, url, log);
    dst.exec('COMMIT; PRAGMA wal_checkpoint(TRUNCATE);');
    dst.close(); dst = null;

    // La copia anterior, si había, queda guardada al lado.
    if (existsSync(target)) {
      const old = `${target}.anterior-${new Date().toISOString().replace(/[:.]/g, '-')}`;
      for (const s of ['', '-wal', '-shm']) if (existsSync(target + s)) renameSync(target + s, old + s);
      log(`La base que había quedó guardada en ${old}`);
    }
    renameSync(tmp, target);
    return counts;
  } finally {
    try { dst?.close(); } catch { /* ya cerrada */ }
    await src.end().catch(() => {});
    clean();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const url = (process.env.MIGRAR_DESDE || '').trim();
  const target = process.argv[2] || process.env.DB_FILE || path.join(process.env.DATA_DIR || path.join(ROOT, 'data'), 'samadhi.db');
  if (!/^postgres(ql)?:\/\//i.test(url)) { console.error('Falta MIGRAR_DESDE con la dirección postgres:// de la base de origen.'); process.exit(1); }
  if (existsSync(target) && !process.argv.includes('--reemplazar')) { console.error(`Ya existe ${target}. Con --reemplazar se guarda esa copia al lado y se arma una nueva.`); process.exit(1); }
  try {
    const counts = await migrar(url, path.resolve(target));
    console.log(`Listo: ${counts.orders} pedidos, ${counts.customers} clientas, ${counts.products} prendas y ${counts.files ?? 0} archivos copiados.`);
  } catch (e) { console.error('No se copió nada:', e.message); process.exit(1); }
}
