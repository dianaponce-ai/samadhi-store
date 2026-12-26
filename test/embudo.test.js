// Embudo de compras: pasos, motivos, campañas y pedidos sin pagar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(os.tmpdir(), 'samadhi-embudo-'));
Object.assign(process.env, { DATA_DIR: dir, DB_FILE: path.join(dir, 's.db'), MP_ACCESS_TOKEN: '', ADMIN_EMAIL: 'adm@x.com', ADMIN_PASSWORD: 'clave-de-prueba-123', SESSION_SECRET: 'x'.repeat(64) });
const { run, get } = await import('../server/lib/db.js');
const { app } = await import('../server/app.js');
const { createAdmin } = await import('../server/lib/auth.js');
const { funnelReport, pruneVisits } = await import('../server/lib/funnel.js');
const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
const B = `http://localhost:${srv.address().port}`;
test.after(() => srv.close());

const post = async (p, body) => { const r = await fetch(B + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, data: await r.json() }; };
const id = (n) => 'visita000000' + n;
const go = (n, paso, more = {}) => post('/api/visita', { id: id(n), paso, orden: 1, origen: { canal: 'Meta', campania: 'Verano' }, ...more });
const variant = get('SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id WHERE p.visible = 1 AND v.stock IS NOT NULL LIMIT 1').id;
run('UPDATE variants SET stock = 10 WHERE id = ?', variant);
const buy = (n, more = {}) => post('/api/checkout', { items: [{ variant_id: variant, qty: 1 }], customer: { name: `Clienta ${n}`, email: `c${n}@x.com`, phone: '2215551234', dni: '30111222' }, shipping: { method: 'retiro' }, visita: id(n), ...more });
const mpSays = (token, approve) => post('/api/dev/mock-payment', { token, approve });

test('cuenta los pasos, los motivos y quiénes quisieron pagar y no pudieron', async () => {
  await go(1, 1);
  await go(2, 5, { motivo: 'envio', origen: { canal: 'Google' } });
  await go(3, 6, { motivo: 'inventado', whatsapp: true });
  for (const n of [4, 5, 6, 7]) await go(n, 7);
  const paid = await buy(4), rejected = await buy(5);
  await buy(6);                                 // fue a Mercado Pago y no volvió
  await buy(7, { payment: 'transferencia' });   // reservó: todavía puede pagar
  await mpSays(paid.data.token, true); await mpSays(rejected.data.token, false);

  const r = funnelReport({ days: 7 });
  assert.deepEqual(r.steps.map((s) => s.n), [7, 6, 6, 6, 6, 5, 4, 1]);
  assert.deepEqual(r.steps.map((s) => s.stayed), [1, 0, 0, 0, 1, 1, 2, 0]);
  assert.deepEqual([r.wanted, r.waiting, r.blocked, r.whatsapp], [3, 1, 2, 1]);
  assert.deepEqual(Object.fromEntries(r.reasons.map((x) => [x.key, x.n])), { envio: 1, rechazado: 1 });
  assert.deepEqual(r.campaigns.map((c) => [c.canal, c.name, c.visits, c.tried, c.paid]), [['Meta', 'Verano', 6, 5, 1], ['Google', '', 1, 0, 0]]);
  assert.deepEqual(r.unpaid.list.map((o) => [o.name, o.why]), [['Clienta 7', 'Falta la transferencia'], ['Clienta 6', 'No terminó el pago en Mercado Pago'], ['Clienta 5', 'Mercado Pago rechazó el pago']]);
  assert.equal(r.unpaid.amount, r.unpaid.list.reduce((a, o) => a + o.total, 0));
  assert.deepEqual([funnelReport({ canal: 'Google' }).total, funnelReport({ canal: 'Google' }).unpaid.total], [1, 0]);
});

test('quien después compra sale de los pedidos sin pagar, aunque sea en otra visita', async () => {
  const again = await buy(5, { visita: id(8) });
  await mpSays(again.data.token, true);
  assert.ok(!funnelReport({}).unpaid.list.some((o) => o.name === 'Clienta 5'));
});

test('los avisos cruzados no retroceden el paso ni pisan el último motivo', async () => {
  await go(9, 4, { orden: 3, motivo: 'cupon' }); await go(9, 2, { orden: 2, motivo: 'error' });
  const v = get('SELECT paso, orden, motivo FROM visitas WHERE id = ?', id(9));
  assert.deepEqual([v.paso, v.orden, v.motivo], [4, 3, 'cupon']);
});

test('el checkout dice el motivo cuando no se puede comprar', async () => {
  assert.equal((await buy(1, { items: [{ variant_id: variant, qty: 20 }, { variant_id: variant, qty: 20 }] })).data.motivo, 'sin_stock');
  assert.equal((await buy(1, { coupon: 'NOEXISTE' })).data.motivo, 'cupon');
});

test('rechaza visitas inválidas, sólo lo ve administración y las viejas se borran', async () => {
  assert.equal((await go(1, 9)).status, 422);
  assert.equal((await post('/api/visita', { id: '<b>', paso: 1, orden: 1 })).status, 422);
  createAdmin('gerente@x.com', 'clave-de-prueba-123', 'Gerente', 'manager');
  const see = async (email) => {
    const l = await fetch(B + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-samadhi-admin': '1' }, body: JSON.stringify({ email, password: 'clave-de-prueba-123' }) });
    return (await fetch(B + '/api/admin/embudo', { headers: { cookie: l.headers.get('set-cookie').split(';')[0], 'x-samadhi-admin': '1' } })).status;
  };
  assert.equal((await fetch(B + '/api/admin/embudo')).status, 401);
  assert.equal(await see('gerente@x.com'), 403);
  assert.equal(await see('adm@x.com'), 200);
  run("UPDATE visitas SET day = '2020-01-01' WHERE id = ?", id(1)); pruneVisits();
  assert.equal(get('SELECT COUNT(*) AS n FROM visitas WHERE id = ?', id(1)).n, 0);
});
