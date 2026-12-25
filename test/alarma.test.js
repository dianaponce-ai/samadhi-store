// Alarma de pedidos: qué responde /api/admin/orders/new y que sin novedades no consulta la base.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'samadhi-alarma-'));
Object.assign(process.env, { DATA_DIR: dir, SESSION_SECRET: 'x'.repeat(64), MP_ACCESS_TOKEN: '', RESEND_API_KEY: '', SMTP_URL: '', PUBLIC_URL: 'http://localhost', ADMIN_EMAIL: 'test@samadhi.local', ADMIN_PASSWORD: 'clave-de-prueba-123' });
const { app } = await import('../server/app.js');
const { run, get, all } = await import('../server/lib/db.js');
const { createOrder, applyPayment, setStatus } = await import('../server/lib/orders.js');
let srv, B, cookie;
before(async () => {
  srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  B = `http://localhost:${srv.address().port}/api/admin`;
  const r = await fetch(B + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'test@samadhi.local', password: 'clave-de-prueba-123' }) });
  cookie = r.headers.get('set-cookie').split(';')[0];
});
after(() => { srv.close(); rmSync(dir, { recursive: true, force: true }); });
const poll = async (after, c = cookie) => { const r = await fetch(`${B}/orders/new${after === undefined ? '' : '?after=' + after}`, { headers: { cookie: c } }); return { status: r.status, ...(await r.json()) }; };
const buy = () => {
  const v = get('SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id WHERE p.visible = 1 AND (v.stock IS NULL OR v.stock > 1)').id;
  return createOrder({ items: [{ variant_id: v, qty: 1 }], customer: { name: 'Ana Prueba', email: 'ana@prueba.com', phone: '1155556666', dni: '30111222' }, shipping: { method: 'correo_domicilio', cp: '1425', calle: 'Honduras', numero: '4800', localidad: 'CABA', provincia: 'CABA' } });
};

test('sin sesión no responde', async () => { assert.equal((await poll(0, '')).status, 401); });

const pay = (number, status = 'approved', id = 'P-' + number) => applyPayment({ id, external_reference: number, status, transaction_amount: 1e9, payment_method_id: 'visa' });

test('sin ningún pago todavía, tampoco mira la base en cada consulta', async () => {
  assert.equal((await poll()).last, 0);
  const { number } = await buy();
  run("INSERT INTO order_events(order_id, kind, message) SELECT id, 'paid', 'x' FROM orders WHERE number = ?", number);
  assert.equal((await poll(0)).last, 0);
  run("DELETE FROM order_events WHERE message = 'x'");
});

test('suena con el pago, no al crearse el pedido, y una sola vez', async () => {
  const start = await poll();
  const a = await buy();
  assert.deepEqual((await poll(start.last)).rows, []);
  await pay(a.number, 'in_process');
  assert.deepEqual((await poll(start.last)).rows, []);
  await pay(a.number);
  const one = await poll(start.last);
  assert.deepEqual(one.rows.map((r) => [r.number, r.status]), [[a.number, 'paid']]);
  await pay(a.number); await pay(a.number); // Mercado Pago repite avisos
  assert.deepEqual((await poll(one.last)).rows, []);
  const ev = all("SELECT message FROM order_events e JOIN orders o ON o.id = e.order_id WHERE o.number = ? AND message LIKE '%P-%'", a.number);
  assert.equal(ev.length, 2); // el historial no se llena de repetidos: uno en proceso y uno aprobado
});

test('también suena al marcar pagada una transferencia, y un pedido viejo que se paga después', async () => {
  const b = await buy(), c = await buy();
  await pay(c.number);
  const { last } = await poll();
  await setStatus(get('SELECT id FROM orders WHERE number = ?', b.number).id, 'paid');
  assert.deepEqual((await poll(last)).rows.map((r) => r.number), [b.number]);
});

test('sin novedades contesta sin mirar la base', async () => {
  const { last } = await poll();
  run("INSERT INTO order_events(order_id, kind, message) SELECT MAX(id), 'paid', 'x' FROM orders");
  assert.equal((await poll(last)).last, last); // salió de la caché: la base ya tiene un aviso mayor
});
