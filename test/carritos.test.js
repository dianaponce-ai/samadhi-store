// Carritos abandonados: una bolsa figura como comprada sólo cuando el pedido se pagó.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(os.tmpdir(), 'samadhi-carritos-'));
Object.assign(process.env, { DATA_DIR: dir, DB_FILE: path.join(dir, 's.db'), MP_ACCESS_TOKEN: '', ADMIN_EMAIL: 'adm@x.com', ADMIN_PASSWORD: 'clave-de-prueba-123', SESSION_SECRET: 'x'.repeat(64) });
const { run, get } = await import('../server/lib/db.js');
const { app } = await import('../server/app.js');
const { setStatus } = await import('../server/lib/orders.js');
const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
const B = `http://localhost:${srv.address().port}`;
test.after(() => srv.close());
const H = { 'Content-Type': 'application/json', 'x-samadhi-admin': '1' };
const post = async (p, body) => { const r = await fetch(B + p, { method: 'POST', headers: H, body: JSON.stringify(body) }); assert.equal(r.status, 200, p); return r; };

test('la bolsa sigue el pago del pedido y sólo las pagadas cuentan como recuperadas', async () => {
  const cookie = (await post('/api/admin/login', { email: 'adm@x.com', password: 'clave-de-prueba-123' })).headers.get('set-cookie').split(';')[0];
  const see = async (p) => (await fetch(B + '/api/admin' + p, { headers: { ...H, cookie } })).json();
  const variant = get('SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id WHERE p.visible = 1 AND v.stock IS NOT NULL LIMIT 1').id;
  run('UPDATE variants SET stock = 10 WHERE id = ?', variant);
  const items = [{ variant_id: variant, qty: 1 }], email = 'ana@x.com';
  await post('/api/cart', { email, name: 'Ana', items });
  run('UPDATE carts SET reminders = 1');
  const state = async () => { const d = await see('/carts'); return [d.rows[0].status, d.stats.recovered, (await see('/stats')).kpis.recoveredCarts]; };
  assert.deepEqual(await state(), ['active', 0, 0]);

  const o = await (await post('/api/checkout', { items, customer: { name: 'Ana Pérez', email, phone: '2215551234', dni: '30111222' }, shipping: { method: 'retiro' } })).json();
  assert.deepEqual(await state(), ['awaiting_payment', 0, 0]);
  const { id } = get('SELECT id FROM orders WHERE number = ?', o.number);
  await setStatus(id, 'cancelled');
  assert.deepEqual(await state(), ['unpaid', 0, 0]);
  run("UPDATE orders SET status = 'pending_payment' WHERE id = ?", id);
  await post('/api/dev/mock-payment', { token: o.token, approve: true });
  assert.deepEqual(await state(), ['converted', 1, 1]);
});
