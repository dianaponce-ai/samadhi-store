// El envío se cobra: Mercado Pago recibe prendas + envío por el mismo total que el pedido.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'samadhi-cobro-'));
Object.assign(process.env, { DATA_DIR: dir, SESSION_SECRET: 'x'.repeat(64), MP_ACCESS_TOKEN: 'APP_USR-prueba', RESEND_API_KEY: '', SMTP_URL: '', PUBLIC_URL: 'http://localhost' });
await import('../server/app.js');
const { get, all, run } = await import('../server/lib/db.js');
const { createOrder, applyPayment } = await import('../server/lib/orders.js');
run('UPDATE variants SET stock = 50');
const realFetch = globalThis.fetch;
let sent;
globalThis.fetch = async (url, opts) => {
  assert.match(String(url), /^https:\/\/api\.mercadopago\.com\/checkout\/preferences$/);
  sent = JSON.parse(opts.body);
  return new Response(JSON.stringify({ id: 'pref', init_point: 'https://mp/pagar' }));
};
after(() => { globalThis.fetch = realFetch; rmSync(dir, { recursive: true, force: true }); });
const sum = (b) => b.items.reduce((a, i) => a + i.unit_price * i.quantity, 0);
const buy = (method = 'correo_domicilio', coupon) => {
  const v = get('SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id WHERE p.visible = 1 AND (v.stock > 5)').id;
  return createOrder({ coupon, items: [{ variant_id: v, qty: 1 }], customer: { name: 'Ana Prueba', email: 'ana@prueba.com', phone: '1155556666', dni: '30111222' }, shipping: { method, cp: '1425', calle: 'Honduras', numero: '4800', localidad: 'CABA', provincia: 'CABA' } });
};
const order = (number) => get('SELECT * FROM orders WHERE number = ?', number);
const alerts = (id) => all("SELECT message FROM order_events WHERE order_id = ? AND kind = 'alert'", id).map((e) => e.message);

test('con envío, Mercado Pago recibe el total del pedido', async () => {
  const o = order((await buy()).number);
  assert.ok(o.shipping_cost > 0);
  assert.equal(sum(sent), o.total);
  assert.equal(sent.shipments, undefined);
  assert.equal(sent.items.at(-1).title, 'Envío');
});

test('con cupón también suma el envío; con retiro no hay ítem de envío', async () => {
  run("INSERT INTO coupons(code, kind, value, active) VALUES('DIEZ', 'percent', 10, 1)");
  const c = order((await buy('correo_domicilio', 'DIEZ')).number);
  assert.ok(c.discount > 0 && c.shipping_cost > 0);
  assert.equal(sum(sent), c.total);
  const r = order((await buy('retiro')).number);
  assert.equal(sum(sent), r.total);
  assert.ok(!sent.items.some((i) => i.id === 'envio'));
});

test('avisa sólo si de verdad se cobró de menos, y deja anotado lo cobrado una sola vez', async () => {
  const pay = (o, extra) => applyPayment({ id: 'P' + o.id, external_reference: o.number, status: 'approved', payment_method_id: 'visa', ...extra });
  const a = order((await buy()).number);
  await pay(a, { transaction_amount: a.subtotal, shipping_amount: a.shipping_cost });
  await pay(a, { transaction_amount: a.subtotal, shipping_amount: a.shipping_cost });
  assert.deepEqual(alerts(a.id), []);
  assert.equal(get("SELECT COUNT(*) AS n FROM order_events WHERE order_id = ? AND message LIKE 'Cobrado en%'", a.id).n, 1);
  const b = order((await buy()).number);
  await pay(b, { transaction_amount: b.subtotal });
  assert.equal(alerts(b.id).length, 1);
  await pay(b, { transaction_amount: b.subtotal, shipping_amount: b.shipping_cost });
  assert.deepEqual(alerts(b.id), []);
});
