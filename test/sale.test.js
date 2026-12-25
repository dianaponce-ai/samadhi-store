// Campaña con fechas: precios, franja, orden de las destinatarias y último día de envío.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(os.tmpdir(), 'samadhi-sale-'));
Object.assign(process.env, { DATA_DIR: dir, DB_FILE: path.join(dir, 's.db'), RESEND_API_KEY: 're_prueba', SMTP_URL: '', PUBLIC_URL: 'https://tienda.test' });
const sent = [];
globalThis.fetch = async (url, o) => { const b = [].concat(JSON.parse(o.body)); sent.push(...b); return new Response(JSON.stringify({ data: b.map((_, i) => ({ id: 'e' + i })) }), { status: 200 }); };
const { run, get } = await import('../server/lib/db.js');
const sale = await import('../server/lib/sale.js');
const promos = await import('../server/lib/promos.js');
const { priceCart } = await import('../server/lib/orders.js');
const { publicCatalog, invalidateCatalog } = await import('../server/lib/catalog.js');

const AR = (s) => Date.parse(s + '-03:00');
const day = (n) => sale.todayAR(Date.now() + n * 864e5);
const set = (o) => { sale.saveSale({ on: true, text: 'Navidad', percent: 15, starts: day(0), ends: day(1), festive: true, ...o }); invalidateCatalog(); };
const pid = Number(run("INSERT INTO products(slug, name, visible) VALUES('vestido', 'Vestido', 1)").lastInsertRowid);
const vid = Number(run('INSERT INTO variants(product_id, price, stock) VALUES(?, 99990, 5)', pid).lastInsertRowid);

test('va del primer minuto del primer día al último del último, hora argentina', () => {
  sale.saveSale({ on: true, text: 'Navidad', percent: 15, starts: '2026-12-25', ends: '2026-12-26' });
  assert.equal(sale.saleLive(AR('2026-12-24T23:59:59')), null);
  assert.ok(sale.saleLive(AR('2026-12-25T00:00:00')));
  assert.ok(sale.saleLive(AR('2026-12-26T23:59:59')));
  assert.equal(sale.saleLive(AR('2026-12-27T00:00:00')), null);
});

test('la vidriera y la compra usan el mismo precio, y el guardado no cambia', () => {
  set();
  const p = publicCatalog().products[0], c = priceCart([{ variant_id: vid, qty: 2 }]);
  assert.equal(p.promo, 84900);
  assert.equal(c.items[0].unit_price, 84900);
  assert.equal(c.items[0].list_price, 99990);
  assert.ok(1 - p.promo / p.price >= 0.15);
  assert.deepEqual(publicCatalog().sale, { text: 'Navidad', festive: true });
  assert.equal(get('SELECT promo_price FROM variants WHERE id = ?', vid).promo_price, null);
  set({ starts: day(-3), ends: day(-1) });
  assert.equal(publicCatalog().products[0].promo, null);
  assert.equal(publicCatalog().sale, null);
  assert.equal(priceCart([{ variant_id: vid, qty: 1 }]).items[0].unit_price, 99990);
});

test('gana el precio más bajo: el propio de la prenda o el de la campaña', () => {
  assert.equal(sale.promoOf({ price: 100000, promo_price: 70000 }, 15), 70000);
  assert.equal(sale.promoOf({ price: 100000, promo_price: 95000 }, 15), 85000);
  assert.equal(sale.promoOf({ price: 100000, promo_price: null }, 0), null);
});

test('rechaza fechas al revés o una campaña vacía', () => {
  assert.throws(() => sale.saveSale({ on: true, text: 'x', starts: '2026-12-26', ends: '2026-12-25' }), /anterior/);
  assert.throws(() => sale.saveSale({ on: true, starts: '2026-12-25', ends: '2026-12-26' }), /texto/);
});

test('una sola compra: cualquier fecha, primero las más recientes, y al pasar el último día no sale más', async () => {
  const buy = (email, ...dias) => { run('INSERT INTO customers(email, name, marketing_consent) VALUES(?,?,1)', email, 'Ana'); dias.forEach((d, i) => run("INSERT INTO orders(number, token, email, name, phone, status, paid_at, subtotal, total, shipping_method) VALUES(?,?,?,'Ana','','delivered',?,1,1,'retiro')", email + i, email + i, email, day(-d) + ' 12:00:00')); };
  buy('vieja@x.com', 700); buy('dos@x.com', 10, 40); buy('reciente@x.com', 5); buy('media@x.com', 120);
  run("INSERT INTO customers(email, name, marketing_consent) VALUES('no@x.com','No',0)");
  assert.deepEqual(promos.audience({ segment: 'una_sola' }).map((x) => x.email), ['reciente@x.com', 'media@x.com', 'vieja@x.com']);
  promos.saveLimit(2);
  const p = promos.saveCampaign(null, { subject: 'Feliz Navidad', title: 'Feliz Navidad', body: 'Hola {nombre}', segment: 'una_sola', send_until: day(0) });
  await promos.startCampaign(p.id, 3); await new Promise((r) => setTimeout(r, 30)); await promos.sendCampaigns();
  assert.deepEqual(sent.map((m) => m.to[0]), ['reciente@x.com', 'media@x.com']);
  run('UPDATE promos SET send_until = ? WHERE id = ?', day(-1), p.id);
  promos.saveLimit(100); await promos.sendCampaigns();
  assert.equal(sent.length, 2);
  assert.equal(promos.campaign(p.id).status, 'enviada');
  assert.equal(promos.campaign(p.id).counts.vencida, 1);
});

test('la imagen de portada va con enlace completo, su texto y el destino del botón', () => {
  const m = promos.preview({ subject: 'a', title: 'b', body: 'c', link: '/#probador', image_url: '/media/x.gif', image_alt: 'Probador "virtual"' });
  assert.match(m.html, /<a href="https:\/\/tienda\.test\/#probador"[^>]*><img src="https:\/\/tienda\.test\/media\/x\.gif"[^>]*alt="Probador &quot;virtual&quot;"/);
  assert.throws(() => promos.preview({ image_url: 'javascript:x' }), /imagen/);
});
