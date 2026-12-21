import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'samadhi-ventas-'));
const { importTiendanubeSales, mapStatus } = await import('../server/lib/import-ventas.js');
await import('../server/lib/jobs.js');
await import('../server/integrations/dragonfish.js');
const { get, all } = await import('../server/lib/db.js');

const order = (n, extra = {}) => ({
  number: n, created_at: '2026-11-02T15:04:05+0000', status: 'open',
  subtotal: { amount: 100000 }, total: { amount: 95000 },
  payment: { gateway: 'mercado-pago', status: 'paid', installments: 3 },
  consumer: { email: 'Lucia@Ejemplo.com', first_name: 'Lucía', last_name: 'Prueba', phone_number: '221', id_document: '30111222' },
  discounts: { coupon: { codes: ['VERANO'] } },
  fulfillment: { status: 'shipped', preference: { type: 'delivery', option: 'Andreani', carrier: 'andreani', shipping_cost: { amount: 5000 }, delivery_address: { zipcode: '1900', street: 'Calle', number: '1', locality: 'La Plata', province: 'Buenos Aires' } } },
  products: [{ title: 'Short Malibu', quantity: 2, unit_price: { amount: 50000 }, variant_combination: [{ name: 'Color', value: 'Beige' }, { name: 'Talle', value: 'M' }], photo_url: 'https://x/y.webp' }],
  ...extra,
});

test('mapea los estados de Tiendanube', () => {
  assert.equal(mapStatus(order(1)), 'shipped');
  assert.equal(mapStatus(order(1, { fulfillment: { status: 'shipped', preference: { type: 'pickup' } } })), 'delivered');
  assert.equal(mapStatus(order(1, { status: 'cancelled', payment: { status: 'refunded' } })), 'refunded');
  assert.equal(mapStatus(order(1, { status: 'cancelled', payment: { status: 'pending' } })), 'cancelled');
  assert.equal(mapStatus(order(1, { payment: { status: 'pending' }, fulfillment: { status: 'unpacked', preference: { type: 'pickup' } } })), 'pending_payment');
  assert.equal(mapStatus(order(1, { fulfillment: { status: 'unshipped', preference: { type: 'delivery' } } })), 'paid');
});

test('importa clientas y ventas sin duplicar y sin tocar stock ni tareas', () => {
  const data = { customers: [{ name: 'Lucía Prueba', email: 'lucia@ejemplo.com', identification: '30111222', phone: '221' }, { name: 'Sin compras', email: 'otra@ejemplo.com' }],
    orders: [order(1053), order(1054, { payment: { gateway: 'offline', status: 'pending' }, fulfillment: { status: 'unpacked', preference: { type: 'pickup' } } })] };
  const s1 = importTiendanubeSales(data);
  assert.equal(s1.customersNew, 2);
  assert.equal(s1.ordersNew, 2);
  const s2 = importTiendanubeSales(data);
  assert.equal(s2.customersNew, 0);
  assert.equal(s2.ordersUpdated, 2);
  const o = get("SELECT * FROM orders WHERE number = 'TN-1053'");
  assert.equal(o.status, 'shipped');
  assert.equal(o.total, 95000);
  assert.equal(o.shipping_cost, 5000);
  assert.equal(o.discount, 10000);
  assert.equal(o.coupon_code, 'VERANO');
  assert.equal(o.source, 'tiendanube');
  assert.equal(o.stock_applied, 0);
  assert.equal(o.customer_id, get("SELECT id FROM customers WHERE email = 'lucia@ejemplo.com'").id);
  assert.equal(all('SELECT * FROM order_items WHERE order_id = ?', o.id).length, 1);
  assert.equal(get("SELECT created_at FROM customers WHERE email = 'lucia@ejemplo.com'").created_at, '2026-11-02 15:04:05');
  const p = get("SELECT * FROM orders WHERE number = 'TN-1054'");
  assert.equal(p.status, 'pending_payment');
  assert.equal(p.payment_method, 'transferencia');
  assert.equal(p.shipping_method, 'retiro');
});
