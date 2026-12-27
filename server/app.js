// La app de la tienda (rutas y arranque de la base). La usan server/index.js (servidor propio) y api/index.js (Vercel).
import express from 'express';
import path from 'node:path';
import { config, ROOT } from './lib/config.js';
import { syncDb, readFile as readStoredFile } from './lib/db.js';
import { ensureFirstAdmin } from './lib/auth.js';
import { HttpError } from './lib/util.js';
import { store } from './routes/store.js';
import { admin } from './routes/admin.js';
import { webhooks } from './routes/webhooks.js';
import { auth, account } from './routes/account.js';
import { PHOTO_LIMIT } from './lib/accounts.js';
import { linceAgent } from './routes/lince.js';
import { storePage } from './lib/storefront.js';

export const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Con Turso, antes de cada pedido se traen los cambios de las otras instancias.
app.use((req, res, next) => { syncDb(); next(); });

app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.set('X-Frame-Options', 'SAMEORIGIN');
  next();
});

// Lo mismo que vercel.json: el panel y la API no se indexan en buscadores, y los videos de portada quedan guardados un año.
app.use((req, res, next) => {
  if (/^\/(admin|api|pedido|pago-simulado)/.test(req.path)) res.set('X-Robots-Tag', 'noindex');
  next();
});
app.use('/media', express.static(path.join(ROOT, 'public/media'), { maxAge: '365d', immutable: true }));

app.use('/api/webhooks', express.json({ limit: '200kb' }), webhooks);
app.use('/api/integrations/lince', express.json({ limit: '25mb' }), linceAgent);
app.post('/api/admin/tryon/garments/:id', express.json({ limit: '4mb' }));
// Clientas y ventas de Tiendanube: puede ser un archivo grande.
app.post('/api/admin/import/tiendanube-ventas', express.json({ limit: '25mb' }));
app.use('/api/admin', express.json({ limit: '2mb' }), admin);
app.use('/api/auth', express.json({ limit: '50kb' }), auth);
app.put('/api/account/photo', express.json({ limit: PHOTO_LIMIT }));
app.use('/api/account', express.json({ limit: '50kb' }), account);
// La foto del probador virtual pesa más que el resto de los pedidos.
app.post('/api/tryon', express.json({ limit: '8mb' }));
app.use('/api', express.json({ limit: '200kb' }), store);

// En Vercel las fotos quedan en su red después del primer pedido. En un servidor propio se guardan en memoria
// las últimas usadas (hasta 64 MB), para no traerlas de la base cada vez. Una foto no cambia: cada una tiene nombre propio.
const photos = new Map();
let photoBytes = 0;
function storedPhoto(name) {
  if (process.env.VERCEL) return readStoredFile(name);
  let f = photos.get(name);
  if (f) photos.delete(name); // se vuelve a poner al final: es la última usada
  else {
    f = readStoredFile(name);
    if (!f || f.data.length > 4e6) return f;
    photoBytes += f.data.length;
  }
  photos.set(name, f);
  for (const [k, old] of photos) { if (photoBytes <= 64e6) break; photos.delete(k); photoBytes -= old.data.length; }
  return f;
}

// Fotos subidas desde el panel: primero en la base, si no en el disco (instalaciones viejas).
app.get('/uploads/*name', (req, res, next) => {
  const name = [].concat(req.params.name).join('/');
  const f = storedPhoto(name);
  if (!f) return next();
  res.set('Content-Type', f.type).set('Cache-Control', 'public, max-age=2592000, s-maxage=31536000, immutable').send(f.data);
});
// Las mismas fotos en JPEG, para los catálogos de Meta y Google (Meta no acepta WebP).
app.get('/fotos/*name', async (req, res, next) => {
  const f = storedPhoto([].concat(req.params.name).join('/').replace(/\.jpg$/, ''));
  if (!f) return next();
  try {
    const { default: sharp } = await import('sharp');
    const jpg = await sharp(f.data).flatten({ background: '#ffffff' }).jpeg({ quality: 86 }).toBuffer();
    res.set('Cache-Control', 'public, max-age=2592000, s-maxage=31536000, immutable').type('jpeg').send(jpg);
  } catch (err) { next(err); }
});
app.use('/uploads', express.static(path.join(config.dataDir, 'uploads'), { maxAge: '30d', immutable: true }));
app.use('/admin', express.static(path.join(ROOT, 'admin'), { index: 'index.html' }));
app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'] }));

// Direcciones de la tienda anterior (Tiendanube): las usan los anuncios, Google y los enlaces compartidos.
// La prenda sale con sus datos ya escritos; cualquier otra dirección abre la tienda y store.js busca la categoría.
const sendStore = (res, slug) => res.set('Cache-Control', 'public, max-age=0, s-maxage=300').type('html').send(storePage(slug).html);
app.get(['/productos/:slug', '/productos/:slug/'], (req, res) => sendStore(res, req.params.slug));
app.get(/^\/(?!api\/|uploads\/|admin(?:\/|$))[^.]*$/, (req, res) => sendStore(res));

app.use('/api', (req, res) => res.status(404).json({ error: 'No existe esa ruta.' }));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.extra || {}) });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'El archivo es demasiado grande.' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'No pudimos leer los datos enviados.' });
  console.error(err);
  res.status(500).json({ error: err.message?.startsWith('Correo Argentino') || err.message?.startsWith('Mercado Pago') ? err.message : 'Algo salió mal. Probá de nuevo en un momento.', ...(err.motivo ? { motivo: err.motivo } : {}) });
});

// Primer arranque: si la base está vacía, carga el catálogo que viene en data/import.
// En Vercel esto se hace al publicar (scripts/seed-db.js), porque la función tiene que arrancar en segundos.
if (!process.env.VERCEL) { const { seedDatabase } = await import('./lib/seed.js'); await seedDatabase(); }
ensureFirstAdmin();
