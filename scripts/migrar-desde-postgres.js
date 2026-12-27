// Mudanza: copia toda la base de Postgres (Neon) a la de MySQL configurada en DB_HOST, DB_NAME, DB_USER y DB_PASSWORD.
// De Postgres sólo lee. Compara fila por fila y, si algo no coincide, deja MySQL como estaba.
// Uso: MIGRAR_DESDE='postgres://…' npm run migrar            (la primera vez también corre sola al arrancar la tienda)
//      MIGRAR_DESDE='postgres://…' npm run migrar -- --reemplazar   (vuelve a copiar, para traer lo último)
// La variable no termina en DATABASE_URL a propósito: con ese nombre la tienda se conectaría a esa base.
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { decryptWith, encryptWith } from '../server/lib/cifrado.js';

const DONE = '_mudanza'; // con guion bajo: no sale en /settings
const q = (name) => '`' + name.replace(/`/g, '``') + '`';
const pq = (name) => `"${name.replace(/"/g, '""')}"`;

// Mismos tipos que usa la tienda con Postgres (server/lib/pg-worker.js).
const types = { getTypeParser: (oid, format) => (oid === 20 || oid === 1700 ? Number : oid === 16 ? (v) => (v === 't' ? 1 : 0) : pg.types.getTypeParser(oid, format)) };

function rowHash(row, cols) {
  const h = createHash('sha256');
  for (const c of cols) {
    const v = row[c];
    if (v === null || v === undefined) h.update('n;');
    else if (v instanceof Uint8Array) h.update(`b${v.length};`).update(v);
    else if (typeof v === 'number') h.update(`d${v};`);
    else h.update(`s${Buffer.byteLength(String(v))};${v};`);
  }
  return h.digest('hex');
}

/**
 * Las claves de Mercado Pago y MiCorreo están cifradas con la dirección de la base vieja (server/lib/mp-keys.js).
 * Acá se pasan a la clave del servidor nuevo; si no, la tienda no podría cobrar al dejar Neon.
 */
function recipherKeys({ get, run }, url, log) {
  const setting = (key) => { const r = get('SELECT value FROM settings WHERE key = ?', key); return r ? JSON.parse(r.value) : null; };
  const stored = setting('_session_secret');
  const next = process.env.SESSION_SECRET?.trim();
  for (const [key, fields] of [['_mp_keys', ['accessToken', 'webhookSecret']], ['_correo_keys', ['apiPassword']]]) {
    const s = setting(key);
    if (!s) continue;
    for (const f of fields.filter((x) => s[x])) {
      const text = decryptWith([url, next, stored].filter(Boolean), s[f]);
      if (text === null) { log(`ATENCIÓN: no se pudo leer ${key}.${f}. Hay que cargar esa clave de nuevo en el panel. ¿MIGRAR_DESDE es igual a la DATABASE_URL de Vercel?`); continue; }
      s[f] = encryptWith(next, text);
      log(`· ${key}.${f}: clave pasada al servidor nuevo`);
    }
    run('UPDATE settings SET value = ? WHERE key = ?', JSON.stringify(s), key);
  }
}

const turno = () => process.env.MIGRAR_VEZ?.trim() || '1';
/** Al arrancar la tienda: copia la primera vez, y de nuevo sólo si cambia MIGRAR_VEZ (para traer lo último al mudar el dominio). */
export async function migrarAlArrancar(url) {
  const { getSetting } = await import('../server/lib/db.js');
  const done = getSetting(DONE);
  if (done.vez === turno()) return;
  await migrar(url, { reemplazar: !!done.vez });
}

export async function migrar(url, { log = console.log, reemplazar = false } = {}) {
  if (!process.env.SESSION_SECRET?.trim()) throw new Error('Falta SESSION_SECRET: con esa clave se guardan cifradas las de Mercado Pago y Correo Argentino.');
  const { db, dbKind, all, get, run, getSetting, setSetting } = await import('../server/lib/db.js');
  if (dbKind !== 'mysql') throw new Error('Faltan DB_HOST, DB_NAME, DB_USER y DB_PASSWORD: la copia va a MySQL.');
  // Las tablas de cada módulo se crean al importarlo.
  await import('../server/routes/admin.js');
  await import('../server/routes/store.js');
  await import('../server/routes/account.js');
  await import('../server/lib/jobs.js');
  if (!reemplazar && getSetting(DONE).at) throw new Error('Los datos ya se copiaron. Para traer lo último: npm run migrar -- --reemplazar, o cambiar MIGRAR_VEZ y reiniciar.');

  const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  const src = new pg.Client({ connectionString: url, ssl: isLocal ? false : { rejectUnauthorized: false }, connectionTimeoutMillis: 30000, types });
  let open = false;
  try {
    await src.connect();
    // Todo sale del mismo instante, aunque entren pedidos mientras se copia.
    await src.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const tables = (await src.query("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' ORDER BY 1")).rows.map((r) => r.name);
    if (!tables.includes('orders') || !tables.includes('products')) throw new Error('La base de origen no parece la de la tienda: faltan las tablas de pedidos y prendas.');

    // Si la tienda nueva ya tomó pedidos, volver a copiar los borraría.
    const known = new Set((await src.query('SELECT number, token FROM orders')).rows.map((o) => `${o.number}|${o.token}`));
    const own = all('SELECT number, token FROM orders').filter((o) => !known.has(`${o.number}|${o.token}`));
    if (own.length) throw new Error(`MySQL tiene ${own.length} pedidos que no están en la base vieja (por ejemplo, ${own[0].number}). No se copia nada para no borrarlos.`);

    const local = all("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'").map((t) => t.name);
    db.exec('BEGIN'); open = true;
    db.exec('SET FOREIGN_KEY_CHECKS = 0');
    for (const t of local) db.exec(`DELETE FROM ${q(t)}`);

    const counts = {};
    for (const t of tables) {
      if (!local.includes(t)) throw new Error(`La tabla "${t}" está en Postgres y no en MySQL.`);
      const cols = (await src.query("SELECT column_name AS name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 ORDER BY ordinal_position", [t])).rows.map((r) => r.name);
      const here = all(`PRAGMA table_info(${t})`).map((c) => c.name);
      const missing = cols.filter((c) => !here.includes(c));
      if (missing.length) throw new Error(`Faltan columnas en "${t}": ${missing.join(', ')}.`);

      const names = cols.map(q).join(', ');
      const insert = `INSERT INTO ${q(t)}(${names}) VALUES(${cols.map(() => '?').join(', ')})`;
      const expected = [], got = [];
      // De a pocas filas: las fotos están en la base y no entran todas juntas en memoria.
      const step = cols.includes('data') ? 10 : 500;
      await src.query(`DECLARE copia NO SCROLL CURSOR FOR SELECT ${cols.map(pq).join(', ')} FROM ${pq(t)}`);
      for (;;) {
        const { rows } = await src.query(`FETCH ${step} FROM copia`);
        if (!rows.length) break;
        for (const row of rows) { run(insert, ...cols.map((c) => row[c] ?? null)); expected.push(rowHash(row, cols)); }
      }
      await src.query('CLOSE copia');

      const order = all(`SELECT column_name AS name FROM information_schema.key_column_usage WHERE table_schema = DATABASE() AND constraint_name = 'PRIMARY' AND table_name = ? ORDER BY ordinal_position`, t).map((c) => q(c.name)).join(', ');
      for (let at = 0; at < expected.length; at += step) for (const row of all(`SELECT ${names} FROM ${q(t)} ORDER BY ${order} LIMIT ? OFFSET ?`, step, at)) got.push(rowHash(row, cols));
      expected.sort(); got.sort();
      if (get(`SELECT COUNT(*) AS n FROM ${q(t)}`).n !== expected.length || expected.length !== got.length || expected.some((h, i) => h !== got[i])) throw new Error(`La copia de "${t}" no quedó igual al original.`);
      counts[t] = got.length;
      log(`· ${t}: ${got.length} filas, iguales al original`);
    }
    recipherKeys({ get, run }, url, log);
    setSetting(DONE, { at: new Date().toISOString(), vez: turno(), pedidos: counts.orders });
    db.exec('COMMIT'); open = false;
    return counts;
  } finally {
    if (open) db.exec('ROLLBACK');
    try { db.exec('SET FOREIGN_KEY_CHECKS = 1'); } catch { /* la conexión se cortó: la próxima ya arranca con el control puesto */ }
    await src.end().catch(() => {});
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const url = (process.env.MIGRAR_DESDE || '').trim();
  if (!/^postgres(ql)?:\/\//i.test(url)) { console.error('Falta MIGRAR_DESDE con la dirección postgres:// de la base de origen.'); process.exit(1); }
  try {
    const c = await migrar(url, { reemplazar: process.argv.includes('--reemplazar') });
    console.log(`Listo: ${c.orders} pedidos, ${c.customers} clientas, ${c.products} prendas y ${c.files ?? 0} archivos copiados.`);
    process.exit(0);
  } catch (e) { console.error('No se copió nada:', e.message); process.exit(1); }
}
