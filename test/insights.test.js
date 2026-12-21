import { test } from 'node:test';
import assert from 'node:assert/strict';
import { segmentOf, customerTable, customerInsights, productInsights } from '../server/lib/insights.js';

const now = Date.parse('2026-12-21T12:00:00Z');
const ago = (d) => new Date(now - d * 864e5).toISOString().replace('T', ' ').slice(0, 19);

test('segmentos de clientas según compras y última compra', () => {
  assert.equal(segmentOf({ orders: 0 }, now), 'sin_compras');
  assert.equal(segmentOf({ orders: 1, last_paid: ago(10) }, now), 'nuevas');
  assert.equal(segmentOf({ orders: 1, last_paid: ago(200) }, now), 'una');
  assert.equal(segmentOf({ orders: 2, last_paid: ago(30) }, now), 'recurrentes');
  assert.equal(segmentOf({ orders: 4, last_paid: ago(30) }, now), 'fieles');
  assert.equal(segmentOf({ orders: 3, last_paid: ago(250) }, now), 'riesgo');
  assert.equal(segmentOf({ orders: 5, last_paid: ago(400) }, now), 'dormidas');
});

test('cruza clientas y pedidos por email e ignora pedidos sin pagar', () => {
  const t = customerTable(
    [{ id: 1, email: 'A@x.com', name: 'Ana', created_at: ago(500) }],
    [
      { email: 'a@x.com', total: 100, status: 'delivered', paid_at: ago(100), created_at: ago(100) },
      { email: 'a@x.com', total: 50, status: 'pending_payment', paid_at: null, created_at: ago(5) },
      { email: 'b@x.com', name: 'Bea', total: 80, status: 'paid', paid_at: ago(3), created_at: ago(3) },
      { email: 'sin-email@tiendanube', total: 10, status: 'paid', paid_at: ago(3), created_at: ago(3) },
    ], now);
  assert.equal(t.length, 2);
  const ana = t.find((c) => c.email === 'a@x.com');
  assert.equal(ana.orders, 1); assert.equal(ana.spent, 100); assert.equal(ana.segment, 'una');
  const ins = customerInsights(t, now);
  assert.equal(ins.totals.buyers, 2);
  assert.equal(ins.totals.revenue, 180);
});

test('detecta prendas que se agotan y stock quieto', () => {
  const r = productInsights(
    [{ id: 1, name: 'Rota', visible: 1 }, { id: 2, name: 'Quieta', visible: 1 }],
    [{ product_id: 1, size: 'M', price: 100, stock: 2 }, { product_id: 2, size: 'L', price: 200, stock: 5 }],
    Array.from({ length: 30 }, (_, i) => ({ product_id: 1, size: 'M', qty: 1, unit_price: 100, paid_at: ago(i * 3) })), now);
  assert.equal(r.runningOut[0].name, 'Rota');
  assert.equal(r.quiet[0].name, 'Quieta');
  assert.equal(r.totals.quietValue, 1000);
});
