// Carga inicial: catálogo de data/import si la base está vacía, videos de portada y prendas del probador.
// Con servidor propio corre al arrancar; en Vercel corre al publicar (scripts/seed-db.js).
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { ROOT } from './config.js';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { get, remoteDb, runBatch } from './db.js';

export async function seedDatabase({ log = () => {} } = {}) {
  // Con Turso y la base vacía: se arma todo en un archivo local y se copia de una vez (fila por fila tardaría muchísimo).
  if (remoteDb && get('SELECT COUNT(*) AS n FROM products').n === 0) {
    const file = path.join(tmpdir(), `samadhi-seed-${Date.now()}.db`);
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO_|LIBSQL_|DATABASE_URL|POSTGRES_|PG[A-Z]*$|^DB_(HOST|NAME)$/.test(k)));
    const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(ROOT, 'scripts/seed-local.js')], { env: { ...env, DB_FILE: file, ADMIN_EMAIL: '', ADMIN_PASSWORD: '' }, stdio: 'inherit' });
    if (r.status !== 0) throw new Error('No se pudo armar el catálogo inicial.');
    const local = new DatabaseSync(file, { readOnly: true });
    const W = [];
    for (const table of ['categories', 'products', 'product_categories', 'variants', 'images', 'banners', 'tryon_garments']) {
      for (const row of local.prepare(`SELECT * FROM ${table}`).all()) {
        const cols = Object.keys(row);
        W.push([`INSERT OR REPLACE INTO ${table}(${cols.join(', ')}) VALUES(${cols.map(() => '?').join(', ')})`, ...cols.map((c) => row[c])]);
      }
    }
    for (const row of local.prepare("SELECT key, value FROM settings WHERE key NOT LIKE '\\_%' ESCAPE '\\'").all()) W.push(['INSERT OR IGNORE INTO settings(key, value) VALUES(?, ?)', row.key, row.value]);
    local.close();
    runBatch(W);
    log(`catálogo copiado a Turso (${W.length} filas)`);
  }
  const csv = path.join(ROOT, 'data/import/tiendanube-productos.csv');
  const fotos = path.join(ROOT, 'data/import/fotos-tiendanube.txt');
  const { importTiendanube, seedBannersIfEmpty, seedFeaturedIfEmpty, importExtras, seedHeroVideo, seedHeroVideos2 } = await import('./importer.js');
  if (get('SELECT COUNT(*) AS n FROM products').n === 0 && existsSync(csv)) {
    const colores = path.join(ROOT, 'data/import/fotos-colores.txt');
    const s = importTiendanube(readFileSync(csv), existsSync(fotos) ? readFileSync(fotos, 'utf8') : '', { colorPhotos: existsSync(colores) ? readFileSync(colores, 'utf8') : '' });
    seedFeaturedIfEmpty();
    seedBannersIfEmpty();
    importExtras(path.join(ROOT, 'data/import/productos-extra.json'));
    console.log(`Catálogo inicial cargado: ${s.products} productos, ${s.images} fotos.`);
  }
  log('catálogo');
  // Portada y probador: con Turso se hace una sola vez (cada publicación no vuelve a recorrerlos).
  const done = remoteDb && get("SELECT 1 AS ok FROM settings WHERE key = '_seed_extras'");
  if (!done) {
    seedHeroVideo(); seedHeroVideos2();
    log('portada');
    const { seedGarments } = await import('./probador.js');
    seedGarments();
    log('probador');
    if (remoteDb) runBatch([["INSERT OR REPLACE INTO settings(key, value) VALUES('_seed_extras', '1')"]]);
  }
  const { ensureFirstAdmin } = await import('./auth.js');
  ensureFirstAdmin();
}
