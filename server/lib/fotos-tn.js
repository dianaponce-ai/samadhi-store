/**
 * Copia las fotos del catálogo que siguen en el CDN de Tiendanube a la base de la tienda,
 * para que no dependan de Tiendanube cuando se cierre esa cuenta.
 *
 * Cada foto se guarda en dos tamaños (1024 y 480 px de ancho) como /uploads/tn/<archivo>-1024.webp
 * y /uploads/tn/<archivo>-480.webp, y todas las referencias se cambian a la de 1024.
 * Se puede correr varias veces: sigue desde donde quedó.
 */
import { all, runBatch, saveFile } from './db.js';

const TN = /^https:\/\/acdn(-us)?\.mitiendanube\.com\//;
const LIKE = '%mitiendanube.com/%';

// Tablas y columnas que pueden tener una foto de Tiendanube.
const REFS = [
  ['images', 'url'],
  ['banners', 'image_url'],
  ['order_items', 'image'],
];

/** Fotos de Tiendanube que todavía se usan en la tienda (sin repetir). */
export function pendingUrls() {
  const set = new Set();
  for (const [t, c] of REFS) for (const r of all(`SELECT DISTINCT ${c} AS u FROM ${t} WHERE ${c} LIKE ?`, LIKE)) if (TN.test(r.u)) set.add(r.u);
  return [...set];
}

/** Nombre local para una foto: el archivo de Tiendanube sin el sufijo de tamaño. */
export function localBase(u) {
  const file = u.split('?')[0].split('/').pop();
  return file.replace(/-\d+-\d+\.(webp|jpe?g|png)$/i, '').replace(/\.(webp|jpe?g|png)$/i, '').replace(/[^\w.-]/g, '_');
}
const sizedTn = (u, w) => u.split('?')[0].replace(/-\d+-\d+\.(webp|jpe?g|png)$/i, w >= 1024 ? '-1024-1024.$1' : `-${w}-0.$1`);

async function grab(u) {
  const r = await fetch(u, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return { type: r.headers.get('content-type') || 'image/webp', buf: Buffer.from(await r.arrayBuffer()) };
}

export function status() {
  const pending = pendingUrls().length;
  const copied = all("SELECT COUNT(*) AS n FROM files WHERE name LIKE 'tn/%-1024.%'")[0]?.n || 0;
  return { pending, copied };
}

/** Copia hasta `limit` fotos pendientes. Devuelve cuántas copió, cuáles fallaron y cuántas quedan. */
export async function copyBatch(limit = 20) {
  const urls = pendingUrls().slice(0, Math.max(1, Math.min(60, limit)));
  const done = [];
  const failed = [];
  await Promise.all(urls.map(async (u) => {
    try {
      const big = await grab(sizedTn(u, 1024));
      let small = null;
      try { small = await grab(sizedTn(u, 480)); } catch { /* si no hay versión chica, se usa la grande */ }
      const ext = /png/.test(big.type) ? 'png' : /jpe?g/.test(big.type) ? 'jpg' : 'webp';
      const base = `tn/${localBase(u)}`;
      saveFile(`${base}-1024.${ext}`, big.type, big.buf);
      saveFile(`${base}-480.${ext}`, (small || big).type, (small || big).buf);
      done.push([u, `/uploads/${base}-1024.${ext}`]);
    } catch (e) {
      failed.push({ url: u, error: String(e.message || e) });
    }
  }));
  const stmts = [];
  for (const [u, local] of done) for (const [t, c] of REFS) stmts.push([`UPDATE ${t} SET ${c} = ? WHERE ${c} = ?`, local, u]);
  if (stmts.length) runBatch(stmts);
  return { copied: done.length, failed, ...status() };
}

