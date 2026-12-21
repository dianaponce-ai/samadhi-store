// Carga inicial: catálogo de data/import si la base está vacía, videos de portada y prendas del probador.
// Con servidor propio corre al arrancar; en Vercel corre al publicar (scripts/seed-db.js).
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { ROOT } from './config.js';
import { get } from './db.js';

export async function seedDatabase({ log = () => {} } = {}) {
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
  seedHeroVideo(); seedHeroVideos2();
  log('portada');
  const { seedGarments } = await import('./probador.js');
  seedGarments();
  log('probador');
  const { ensureFirstAdmin } = await import('./auth.js');
  ensureFirstAdmin();
}
