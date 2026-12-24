// Importa clientas y ventas leídas del administrador de Tiendanube (API v1 del admin).
// Se puede correr varias veces: las clientas se cruzan por email y las ventas por número (TN-1053).
// Las ventas importadas quedan marcadas con source = 'tiendanube': no mandan emails, no tocan el stock,
// no entran en los recordatorios ni en la cancelación automática, y no aparecen como pendientes de cargar en Lince.
import crypto from 'node:crypto';
import { all, get, runBatch } from './db.js';
import { HttpError } from './util.js';

const sqlDate = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 19).replace('T', ' ');
};
const money = (x) => Math.round(Number(x?.amount ?? x) || 0);
const clean = (s, n = 200) => String(s ?? '').trim().slice(0, n);
const lower = (s) => clean(s, 200).toLowerCase();

/** Estado de la venta en la tienda a partir de los tres estados de Tiendanube. */
export function mapStatus(o) {
  const st = String(o.status || ''), pay = String(o.payment?.status || ''), ful = String(o.fulfillment?.status || '');
  const pickup = o.fulfillment?.preference?.type === 'pickup';
  if (pay === 'refunded') return 'refunded';
  if (pay === 'voided') return 'cancelled';
  if (st === 'cancelled') return 'cancelled';
  const paid = pay === 'paid' || pay === 'partially_refunded' || pay === 'authorized';
  if (!paid) return st === 'archived' ? 'cancelled' : 'pending_payment';
  if (ful === 'delivered') return 'delivered';
  if (ful === 'shipped' || ful === 'fulfilled') return pickup ? 'delivered' : 'shipped';
  if (st === 'closed' || st === 'archived') return 'delivered';
  return 'paid';
}

export function importTiendanubeSales({ customers = [], orders = [] } = {}) {
  if (!Array.isArray(customers) || !Array.isArray(orders)) throw new HttpError(422, 'Los datos no tienen el formato esperado (clientas y ventas).');
  if (!customers.length && !orders.length) throw new HttpError(422, 'No vinieron clientas ni ventas para importar.');
  const stats = { customers: 0, customersNew: 0, orders: 0, ordersNew: 0, ordersUpdated: 0, skipped: 0, consent: 0 };

  // Fecha de alta de cada clienta: su primera compra en Tiendanube.
  const firstOrder = new Map();
  for (const o of orders) {
    const e = lower(o.consumer?.email), at = sqlDate(o.created_at);
    if (e && at && (!firstOrder.has(e) || at < firstOrder.get(e))) firstOrder.set(e, at);
  }

  // Todo se arma primero (con ids propios) y se escribe de una vez: con Turso es mucho más rápido.
  const W = [];
  const byEmail = new Map(all('SELECT id, email, name, phone, dni FROM customers').map((c) => [c.email, c]));
  let nextCustomer = (get('SELECT COALESCE(MAX(id), 0) AS n FROM customers').n || 0) + 1;
  let nextOrder = (get('SELECT COALESCE(MAX(id), 0) AS n FROM orders').n || 0) + 1;
  const upsertCustomer = ({ email, name, phone, dni, created_at }) => {
    const ex = byEmail.get(email);
    if (ex) {
      const upd = { name: ex.name || name, phone: ex.phone || phone, dni: ex.dni || dni };
      if (upd.name !== ex.name || upd.phone !== ex.phone || upd.dni !== ex.dni) {
        W.push(['UPDATE customers SET name = ?, phone = ?, dni = ? WHERE id = ?', upd.name, upd.phone, upd.dni, ex.id]);
        Object.assign(ex, upd);
      }
      return ex.id;
    }
    const id = nextCustomer++;
    W.push(["INSERT INTO customers(id, email, name, phone, dni, notes, created_at) VALUES(?,?,?,?,?, 'Importada de Tiendanube', ?)",
      id, email, name, phone, dni, created_at || sqlDate(new Date().toISOString())]);
    byEmail.set(email, { id, email, name, phone, dni });
    stats.customersNew++;
    return id;
  };

  for (const c of customers) {
    const email = lower(c.email);
    if (!email.includes('@')) { stats.skipped++; continue; }
    upsertCustomer({ email, name: clean(c.name), phone: clean(c.phone, 40), dni: clean(c.identification, 20), created_at: firstOrder.get(email) || (c.created_at ? sqlDate(c.created_at) : null) });
    // ¿Aceptó recibir promociones? Sin el dato queda como estaba (vacío: no se sabe).
    const accepts = c.accepts_marketing ?? c.acceptsMarketing;
    if (typeof accepts === 'boolean') { W.push(['UPDATE customers SET marketing_consent = ? WHERE email = ?', accepts ? 1 : 0, email]); stats.consent++; }
    stats.customers++;
  }

  const existingOrders = new Map(all("SELECT id, number FROM orders WHERE number LIKE 'TN-%'").map((o) => [o.number, o.id]));
  for (const o of orders) {
    const c = o.consumer || {};
    const email = lower(c.email);
    const number = `TN-${clean(o.number, 20)}`;
    const created = sqlDate(o.created_at);
    if (!o.number || !created) { stats.skipped++; continue; }
    const name = clean([c.first_name, c.last_name].filter(Boolean).join(' ')) || email;
    const customerId = email.includes('@') ? upsertCustomer({ email, name, phone: clean(c.phone_number, 40), dni: clean(c.id_document, 20), created_at: firstOrder.get(email) }) : null;

    const pref = o.fulfillment?.preference || {};
    const pickup = pref.type === 'pickup';
    const a = pref.delivery_address || {};
    const address = pickup ? {} : { cp: clean(a.zipcode, 10), calle: clean(a.street), numero: clean(a.number, 20), piso: clean(a.floor, 20), depto: '', localidad: clean(a.locality || a.city), provincia: clean(a.province), referencia: clean([a.betweenStreet, a.reference, a.observations].filter(Boolean).join(' · '), 300) };
    const subtotal = money(o.subtotal), total = money(o.total), shipping = money(pref.shipping_cost);
    const discount = Math.max(0, subtotal + shipping - total);
    const status = mapStatus(o);
    const paid = !['pending_payment', 'cancelled'].includes(status) || (status === 'cancelled' && o.payment?.status === 'paid');
    const gateway = String(o.payment?.gateway || '');
    const method = gateway === 'offline' ? 'transferencia' : gateway === 'mercado-pago' ? 'mercadopago' : clean(gateway, 40);
    const shipInfo = pickup ? `Retiro en el local${pref.option ? ` (${clean(pref.option)})` : ''}` : `Envío ${clean([pref.carrier, pref.option].filter(Boolean).join(' · '))}`;
    const note = `Venta #${clean(o.number, 20)} de Tiendanube · ${shipInfo}${o.payment?.installments > 1 ? ` · ${o.payment.installments} cuotas` : ''}`;
    const items = (o.products || []).map((p) => ({
      name: clean(p.title), variant_label: (p.variant_combination || []).map((v) => clean(v.value, 40)).filter(Boolean).join(' · '),
      image: clean(p.photo_url, 500), unit_price: money(p.unit_price), qty: Math.max(1, Math.round(Number(p.quantity) || 1)),
    }));

    const fields = {
      customer_id: customerId, email: email || 'sin-email@tiendanube', name, phone: clean(c.phone_number, 40), dni: clean(c.id_document, 20),
      status, payment_status: status === 'refunded' ? 'refunded' : paid ? 'approved' : 'pending', payment_method: method,
      subtotal, discount, shipping_cost: shipping, total, coupon_code: clean((o.discounts?.coupon?.codes || []).join(', '), 60),
      shipping_method: pickup ? 'retiro' : 'andreani_domicilio', shipping_address: JSON.stringify(address),
      customer_note: clean(typeof o.remarks === 'string' ? o.remarks : c.remarks, 1000), internal_note: note,
      created_at: created, paid_at: paid ? created : null,
    };
    let id = existingOrders.get(number);
    if (id) {
      const cols = Object.keys(fields);
      W.push([`UPDATE orders SET ${cols.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`, ...cols.map((k) => fields[k]), id]);
      W.push(['DELETE FROM order_items WHERE order_id = ?', id]);
      stats.ordersUpdated++;
    } else {
      id = nextOrder++;
      existingOrders.set(number, id);
      const cols = ['id', ...Object.keys(fields), 'number', 'token', 'source', 'stock_applied', 'lince_at', 'updated_at'];
      const vals = [id, ...Object.values(fields), number, crypto.randomBytes(16).toString('hex'), 'tiendanube', 0, created, created];
      W.push([`INSERT INTO orders(${cols.join(', ')}) VALUES(${cols.map(() => '?').join(', ')})`, ...vals]);
      W.push(['INSERT INTO order_events(order_id, at, kind, message) VALUES(?,?,?,?)', id, created, 'created', `Venta importada de Tiendanube (#${clean(o.number, 20)})`]);
      stats.ordersNew++;
    }
    for (const it of items) W.push(['INSERT INTO order_items(order_id, name, variant_label, image, unit_price, qty) VALUES(?,?,?,?,?,?)', id, it.name, it.variant_label, it.image, it.unit_price, it.qty]);
    stats.orders++;
  }
  runBatch(W);
  stats.totalCustomers = get('SELECT COUNT(*) AS n FROM customers').n;
  stats.totalOrders = get("SELECT COUNT(*) AS n FROM orders WHERE source = 'tiendanube'").n;
  return stats;
}

export const importedSummary = () => ({
  orders: get("SELECT COUNT(*) AS n, MIN(created_at) AS desde, MAX(created_at) AS hasta FROM orders WHERE source = 'tiendanube'"),
  customers: get("SELECT COUNT(*) AS n FROM customers WHERE notes = 'Importada de Tiendanube'").n,
  byStatus: all("SELECT status, COUNT(*) AS n FROM orders WHERE source = 'tiendanube' GROUP BY status"),
});
