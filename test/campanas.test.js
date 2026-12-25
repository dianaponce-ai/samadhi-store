// Campañas: direcciones de la tienda anterior, catálogo para Meta y Google, y píxel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(os.tmpdir(), 'samadhi-camp-'));
Object.assign(process.env, { DATA_DIR: dir, DB_FILE: path.join(dir, 's.db'), PUBLIC_URL: 'https://samadhi-store.vercel.app' });
const { run, setSetting, saveFile } = await import('../server/lib/db.js');
const { app } = await import('../server/app.js');
const { invalidateCatalog, publicCatalog } = await import('../server/lib/catalog.js');
const { default: sharp } = await import('sharp');
const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
const B = `http://localhost:${srv.address().port}`;
test.after(() => srv.close());
const cat = publicCatalog();
const p = cat.products.find((x) => x.slug === 'top-milva-4hfef');

test('el enlace viejo de una prenda trae sus datos, con y sin barra final y con parámetros', async () => {
  for (const u of ['/productos/top-milva-4hfef/', '/productos/top-milva-4hfef', '/productos/top-milva-4hfef/?entry_path=category&utm_source=ig']) {
    const r = await fetch(B + u), t = await r.text();
    assert.equal(r.status, 200);
    assert.match(t, /<title>Top Milva · Samadhi Style<\/title>/);
    assert.match(t, /rel="canonical" href="https:\/\/www\.samadhistyle\.com\.ar\/productos\/top-milva-4hfef\/"/);
    const ld = JSON.parse(t.match(/ld\+json">(.*?)<\/script>/s)[1]);
    assert.equal(ld.offers.length, p.variants.length);
  }
});

test('una prenda que ya no está y una categoría vieja abren la tienda; la API sigue dando 404', async () => {
  for (const u of ['/productos/camisaco-savage-4qlg8/', '/collecion-ss27/boho-ssl9y/']) {
    const r = await fetch(B + u);
    assert.equal(r.status, 200); assert.match(await r.text(), /id="shop"/);
  }
  assert.equal((await fetch(B + '/api/no-existe')).status, 404);
  assert.equal((await fetch(B + '/uploads/no-existe')).status, 404);
  assert.ok(cat.categories.some((c) => c.slug === 'boho'));
});

test('el catálogo trae todas las variantes visibles, sin repetir y con el precio de la tienda', async () => {
  run('UPDATE variants SET promo_price = price - 1000 WHERE id = ?', p.variants[0].id); invalidateCatalog();
  const r = await fetch(B + '/api/catalogo.xml'), x = await r.text();
  assert.match(r.headers.get('content-type'), /xml/);
  const ids = [...x.matchAll(/<g:id>(.*?)<\/g:id>/g)].map((m) => m[1]);
  assert.equal(ids.length, cat.products.reduce((n, q) => n + q.variants.length, 0));
  const ss27 = [...x.matchAll(/<g:custom_label_0>Tienda SS27</g)].length;
  assert.equal(ss27, cat.products.filter((q) => q.isNew).reduce((n, q) => n + q.variants.length, 0));
  assert.equal(new Set(ids).size, ids.length);
  const item = x.split('<item>').find((i) => i.includes(`<g:id>sam-${p.variants[0].id}</g:id>`));
  assert.match(item, new RegExp(`<g:price>${p.variants[0].price}\\.00 ARS</g:price><g:sale_price>${p.variants[0].price - 1000}\\.00 ARS`));
  assert.match(item, /<g:link>https:\/\/www\.samadhistyle\.com\.ar\/productos\/top-milva-4hfef\/<\/g:link>/);
  assert.doesNotMatch(x, /&(?!amp;|lt;|gt;|quot;|apos;)/);
});

test('las fotos guardadas en WebP salen en JPEG para los catálogos', async () => {
  const webp = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#aa5533' } }).webp().toBuffer();
  saveFile('tn/prueba-1024.webp', 'image/webp', webp);
  const r = await fetch(B + '/fotos/tn/prueba-1024.webp.jpg');
  assert.equal(r.headers.get('content-type'), 'image/jpeg');
  assert.equal((await sharp(Buffer.from(await r.arrayBuffer())).metadata()).format, 'jpeg');
});

test('la política de privacidad cuenta lo que se mide sólo cuando está conectado', () => {
  const get = () => { invalidateCatalog(); return publicCatalog(); };
  assert.match(get().content.privacy, /Hoy no usamos cookies de publicidad/);
  setSetting('tracking', { ga4Id: 'G-PRUEBA1', gtmId: '', metaPixelId: '123456789012345', ecommerce: true });
  const c = get();
  assert.equal(c.tracking.metaPixelId, '123456789012345');
  assert.doesNotMatch(c.content.privacy, /Hoy no usamos cookies de publicidad/);
  assert.match(c.content.privacy, /Google y Meta/);
});
