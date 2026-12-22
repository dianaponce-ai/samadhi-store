/**
 * Copia las fotos del catálogo que siguen en el CDN de Tiendanube a la base de la tienda,
 * para que no dependan de Tiendanube cuando se cierre esa cuenta.
 *
 * Cada foto se guarda en dos tamaños (1024 y 480 px de ancho) como /uploads/tn/<archivo>-1024.webp
 * y /uploads/tn/<archivo>-480.webp, y todas las referencias se cambian a la de 1024.
 * Se puede correr varias veces: sigue desde donde quedó.
 */
import { all, get, run, runBatch } from './db.js';

const TN = /^https:\/\/acdn(-us)?\.mitiendanube\.com\//;
const LIKE = '%mitiendanube.com/%';

// Tablas y columnas que pueden tener una foto de Tiendanube.
const REFS = [
  ['images', 'url'],
  ['banners', 'image_url'],
  ['order_items', 'image'],
];

/** Fotos de Tiendanube que todavía se usan en la tienda (sin repetir). */
function allTnUrls() {
  const set = new Set();
  for (const [t, c] of REFS) for (const r of all(`SELECT DISTINCT ${c} AS u FROM ${t} WHERE ${c} LIKE ?`, LIKE)) if (TN.test(r.u)) set.add(r.u);
  return [...set];
}

// Fotos que Tiendanube ya no entrega (403/404, por ejemplo de prendas borradas): no se reintentan.
const FAILED_KEY = '_fotos_tn_fallidas';
function failedSet() {
  const r = get('SELECT value FROM settings WHERE key = ?', FAILED_KEY);
  try { return new Set(r ? JSON.parse(r.value) : []); } catch { return new Set(); }
}
function saveFailed(set) {
  run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', FAILED_KEY, JSON.stringify([...set]));
}

export function pendingUrls() {
  const failed = failedSet();
  return allTnUrls().filter((u) => !failed.has(u));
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
  const failed = failedSet();
  const pending = pendingUrls().length;
  const copied = all("SELECT COUNT(*) AS n FROM files WHERE name LIKE 'tn/%-1024.%'")[0]?.n || 0;
  // Fotos que no se pudieron copiar, separadas entre las del catálogo y las de ventas viejas.
  const catalog = new Set(all('SELECT DISTINCT url AS u FROM images UNION SELECT DISTINCT image_url FROM banners').map((r) => r.u));
  const still = new Set(allTnUrls());
  const lost = [...failed].filter((u) => still.has(u));
  return { pending, copied, failed: lost.length, failedCatalog: lost.filter((u) => catalog.has(u)), failedOrders: lost.filter((u) => !catalog.has(u)).length };
}

/** Copia hasta `limit` fotos pendientes. Devuelve cuántas copió, cuáles fallaron y cuántas quedan. */
// Reparte las fotos pendientes en `parts` grupos para copiarlas en paralelo sin pisarse.
const partOf = (u, parts) => { let h = 0; for (const ch of u) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % parts; };

export async function copyBatch(limit = 20, { part = 0, parts = 1 } = {}) {
  parts = Math.max(1, Math.min(16, parts | 0));
  const urls = pendingUrls().filter((u) => parts === 1 || partOf(u, parts) === part).slice(0, Math.max(1, Math.min(60, limit)));
  const files = [];
  const done = [];
  const failed = [];
  await Promise.all(urls.map(async (u) => {
    try {
      const big = await grab(sizedTn(u, 1024));
      let small = null;
      try { small = await grab(sizedTn(u, 480)); } catch { /* si no hay versión chica, se usa la grande */ }
      const ext = /png/.test(big.type) ? 'png' : /jpe?g/.test(big.type) ? 'jpg' : 'webp';
      const base = `tn/${localBase(u)}`;
      files.push([`${base}-1024.${ext}`, big.type, big.buf], [`${base}-480.${ext}`, (small || big).type, (small || big).buf]);
      done.push([u, `/uploads/${base}-1024.${ext}`]);
    } catch (e) {
      failed.push({ url: u, error: String(e.message || e) });
    }
  }));
  // Se guardan en pocas escrituras (cada escritura a la base remota tarda): grupos de hasta ~3 MB.
  let group = [];
  let bytes = 0;
  const flush = () => { if (group.length) runBatch(group, group.length); group = []; bytes = 0; };
  for (const [name, type, buf] of files) {
    if (bytes + buf.length > 1.5e6) flush();
    group.push(['INSERT OR REPLACE INTO files(name, type, data) VALUES(?,?,?)', name, type, buf]);
    bytes += buf.length;
  }
  flush();
  const stmts = [];
  for (const [u, local] of done) for (const [t, c] of REFS) stmts.push([`UPDATE ${t} SET ${c} = ? WHERE ${c} = ?`, local, u]);
  if (stmts.length) runBatch(stmts);
  const gone = failed.filter((f) => /HTTP 40[34]|HTTP 410/.test(f.error));
  if (gone.length) { const set = failedSet(); for (const f of gone) set.add(f.url); saveFailed(set); }
  const st = status();
  return { ...st, copied: done.length, totalCopied: st.copied, failedNow: failed };
}

