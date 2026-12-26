import { Router, raw, json as expressJson } from 'express';
const express_json_big = expressJson({ limit: '4mb' });
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { all, get, run, tx, getSetting, setSetting, saveFile } from '../lib/db.js';
import { importTiendanubeSales, importedSummary } from '../lib/import-ventas.js';
import { config } from '../lib/config.js';
import { mpKeys, mpKeysStatus, saveMpKeys, clearMpKeys } from '../lib/mp-keys.js';
import { HttpError, slugify, isEmail } from '../lib/util.js';
import { invalidateCatalog } from '../lib/catalog.js';
import { requireAdmin, requireRole, staffFrom, hasStaffSession, checkPassword, setSession, clearSession, loginLimiter, createAdmin, checkLength, ROLES } from '../lib/auth.js';
import * as orders from '../lib/orders.js';
import * as correo from '../integrations/correo.js';
import { correoKeysStatus, saveCorreoKeys, clearCorreoKeys } from '../lib/correo-keys.js';
import { TARIFAS_DESDE, paquete, kilosFacturables } from '../lib/correo-tarifas.js';
import { makeLabelPdf } from '../lib/pdf.js';
import * as mp from '../integrations/mercadopago.js';
import { importTiendanube, seedBannersIfEmpty } from '../lib/importer.js';
import * as lince from '../integrations/dragonfish.js';
import { computeStats, resolveRange } from '../lib/stats-core.js';
import { customerTable, customerInsights, productInsights, timeInsights, salesIdeas, SEGMENTS } from '../lib/insights.js';
import { funnelReport } from '../lib/funnel.js';
import { receiptsOf, readReceipt, RECEIPT_EXT } from '../lib/receipts.js';
import * as content from '../lib/content.js';
import * as tryon from '../integrations/fashn.js';
import * as probador from '../lib/probador.js';
import * as clothSeg from '../lib/cloth-seg.js';
import * as tryonMail from '../lib/tryon-mail.js';
import * as promos from '../lib/promos.js';
import { saleSettings, saleLive, saveSale, todayAR } from '../lib/sale.js';
import { newOrders } from '../lib/new-orders.js';
import { sendAccessLink, setCustomerPassword, setStaffPassword, photoAt } from '../lib/accounts.js';
import * as fotosTn from '../lib/fotos-tn.js';

export const admin = Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const int = (v, d = null) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? d : Math.round(Number(v)));

// ── Sesión ─────────────────────────────────────────────────────
admin.post('/login', loginLimiter, (req, res) => {
  const { email, password } = req.body || {};
  const u = get('SELECT * FROM admin_users WHERE email = ?', String(email || '').toLowerCase().trim());
  if (!u || !checkPassword(password, u.password_hash)) throw new HttpError(401, 'El email o la contraseña no coinciden.');
  setSession(res, u);
  res.json({ email: u.email, name: u.name, role: u.role });
});
admin.post('/logout', (req, res) => { clearSession(res); res.json({ ok: true }); });
admin.get('/setup-needed', (req, res) => res.json({ needed: get('SELECT COUNT(*) AS n FROM admin_users').n === 0 }));

// Alarma de pedidos: va antes de requireAdmin porque se consulta cada 20 segundos y, si no hay nada nuevo, no toca la base.
admin.get('/orders/new', wrap(async (req, res) => {
  const expired = () => res.status(401).json({ error: 'Tu sesión venció. Volvé a entrar.' });
  if (!hasStaffSession(req)) return expired();
  const r = await newOrders(int(req.query.after), () => staffFrom(req));
  if (!r) return expired();
  res.set('Cache-Control', 'private, no-store').json(r);
}));

admin.use(requireAdmin);
admin.get('/me', (req, res) => res.json({ ...req.admin, roleLabel: ROLES[req.admin.role] }));
const onlyAdmin = requireRole('admin');

// ── Resumen ────────────────────────────────────────────────────
admin.get('/dashboard', (req, res) => {
  const paidStates = "('paid','preparing','ready_pickup','shipped','delivered')";
  const sales = (days) => get(`SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS total FROM orders WHERE status IN ${paidStates} AND paid_at >= datetime('now', ?)`, `-${days} days`);
  const byStatus = Object.fromEntries(all('SELECT status, COUNT(*) AS n FROM orders GROUP BY status').map((r) => [r.status, r.n]));
  const daily = all(`SELECT date(paid_at) AS day, SUM(total) AS total, COUNT(*) AS orders FROM orders
                     WHERE status IN ${paidStates} AND paid_at >= datetime('now','-30 days') GROUP BY day ORDER BY day`);
  const lowStock = all(`SELECT v.id, v.color, v.size, v.stock, p.id AS product_id, p.name FROM variants v JOIN products p ON p.id = v.product_id
                        WHERE p.visible = 1 AND v.stock IS NOT NULL AND v.stock BETWEEN 1 AND 2 ORDER BY v.stock, p.name LIMIT 12`);
  const top = all(`SELECT oi.name, SUM(oi.qty) AS qty, SUM(oi.qty * oi.unit_price) AS total FROM order_items oi JOIN orders o ON o.id = oi.order_id
                   WHERE o.status IN ${paidStates} AND o.paid_at >= datetime('now','-30 days') GROUP BY oi.name ORDER BY qty DESC LIMIT 6`);
  const recent = all('SELECT id, number, name, total, status, created_at FROM orders ORDER BY id DESC LIMIT 8');
  const catalog = get(`SELECT COUNT(*) AS products, SUM(visible) AS visible FROM products`);
  const soldOut = get(`SELECT COUNT(*) AS n FROM products p WHERE p.visible = 1 AND NOT EXISTS (SELECT 1 FROM variants v WHERE v.product_id = p.id AND (v.stock IS NULL OR v.stock > 0))`).n;
  res.json({ today: sales(1), week: sales(7), month: sales(30), byStatus, daily, lowStock, top, recent, catalog: { ...catalog, soldOut }, toShip: (byStatus.paid || 0) + (byStatus.preparing || 0) });
});

// ── Pedidos ────────────────────────────────────────────────────
admin.get('/orders', (req, res) => {
  const { status = '', q = '' } = req.query;
  const page = Math.max(1, int(req.query.page, 1));
  const where = [], p = [];
  if (status) { where.push('status = ?'); p.push(status); }
  if (q) { where.push('(number LIKE ? OR name LIKE ? OR email LIKE ? OR andreani_number LIKE ?)'); p.push(...Array(4).fill(`%${q}%`)); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = get(`SELECT COUNT(*) AS n FROM orders ${w}`, ...p).n;
  const rows = all(`SELECT id, number, name, email, total, status, payment_status, shipping_method, andreani_number, created_at,
                    (SELECT SUM(qty) FROM order_items WHERE order_id = orders.id) AS units,
                    (SELECT COUNT(*) FROM payment_receipts WHERE order_id = orders.id) AS receipts FROM orders ${w} ORDER BY id DESC LIMIT 50 OFFSET ?`, ...p, (page - 1) * 50);
  res.json({ rows, total, page, statuses: orders.ORDER_STATUS, methods: orders.SHIPPING_METHOD });
});

admin.get('/orders.csv', (req, res) => {
  const rows = all(`SELECT number, created_at, status, payment_status, name, email, phone, dni, subtotal, discount, shipping_cost, total, coupon_code,
                    shipping_method, shipping_address, andreani_number FROM orders ORDER BY id DESC`);
  const cols = Object.keys(rows[0] || { number: '' });
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename="pedidos-samadhi.csv"');
  res.send('﻿' + [cols.join(';'), ...rows.map((r) => cols.map((c) => esc(r[c])).join(';'))].join('\n'));
});

function orderDetail(id) {
  const o = get('SELECT * FROM orders WHERE id = ?', id);
  if (!o) throw new HttpError(404, 'No encontramos ese pedido.');
  return {
    ...o,
    shipping_address: JSON.parse(o.shipping_address || '{}'),
    tracking_events: JSON.parse(o.tracking_events || '[]'),
    items: all('SELECT * FROM order_items WHERE order_id = ?', id),
    events: all('SELECT * FROM order_events WHERE order_id = ? ORDER BY id DESC', id),
    receipts: receiptsOf(id),
    statusLabel: orders.ORDER_STATUS[o.status],
    methodLabel: orders.SHIPPING_METHOD[o.shipping_method],
    paymentLabel: mp.PAYMENT_STATUS_ES[o.payment_status] || o.payment_status,
    trackingUrl: o.andreani_number ? correo.SEGUIMIENTO_WEB : '',
    micorreo: { connected: correoKeysStatus().connected, web: correo.MICORREO_WEB },
    customerOrders: get('SELECT COUNT(*) AS n FROM orders WHERE customer_id = ?', o.customer_id).n,
  };
}
admin.get('/orders/:id', (req, res) => res.json(orderDetail(int(req.params.id))));
admin.get('/orders/:id/receipts/:rid', (req, res) => {
  const f = readReceipt(int(req.params.id), int(req.params.rid));
  if (!f) throw new HttpError(404, 'No encontramos ese comprobante.');
  res.set('Content-Type', f.type).set('Cache-Control', 'private, no-store')
    .set('Content-Disposition', `inline; filename="comprobante-${int(req.params.rid)}.${RECEIPT_EXT[f.type]}"`).send(f.data);
});
admin.post('/orders/:id/status', wrap(async (req, res) => {
  await orders.setStatus(int(req.params.id), req.body?.status, req.admin.email);
  res.json(orderDetail(int(req.params.id)));
}));
admin.post('/orders/:id/note', (req, res) => {
  run('UPDATE orders SET internal_note = ? WHERE id = ?', String(req.body?.note || '').slice(0, 2000), int(req.params.id));
  res.json(orderDetail(int(req.params.id)));
});
admin.post('/orders/:id/shipment', wrap(async (req, res) => {
  await orders.createShipment(int(req.params.id));
  res.json(orderDetail(int(req.params.id)));
}));
admin.post('/orders/:id/tracking', (req, res) => {
  orders.saveTracking(int(req.params.id), req.body?.number, req.admin.email);
  res.json(orderDetail(int(req.params.id)));
});
admin.get('/orders/:id/label', (req, res) => {
  const o = get('SELECT * FROM orders WHERE id = ?', int(req.params.id));
  if (!o) throw new HttpError(404, 'No encontramos ese pedido.');
  if (o.shipping_method === 'retiro') throw new HttpError(400, 'Este pedido es para retirar en el local.');
  const pdf = makeLabelPdf(o, { ...getSetting('shipping'), store: getSetting('store'), kilos: kilosFacturables(paquete(orders.packageItems(o.id))) });
  res.set('Content-Type', 'application/pdf').set('Cache-Control', 'private, no-store').set('Content-Disposition', `inline; filename="rotulo-${o.number}.pdf"`).send(pdf);
});
admin.post('/orders/:id/refund', onlyAdmin, wrap(async (req, res) => {
  const o = get('SELECT * FROM orders WHERE id = ?', int(req.params.id));
  if (!o) throw new HttpError(404, 'No encontramos ese pedido.');
  if (!o.payment_id || o.payment_id.startsWith('SIM') || mpKeys.mock) {
    await orders.setStatus(o.id, 'refunded', req.admin.email);
  } else {
    const amount = int(req.body?.amount);
    await mp.refundPayment(o.payment_id, amount && amount < o.total ? amount : undefined);
    orders.addEvent(o.id, 'payment', `Devolución pedida en Mercado Pago${amount ? ' por ' + amount : ' total'} (${req.admin.email})`);
    if (!amount || amount >= o.total) await orders.setStatus(o.id, 'refunded', req.admin.email);
  }
  res.json(orderDetail(o.id));
}));
admin.post('/orders/:id/sync-payment', wrap(async (req, res) => {
  const o = get('SELECT * FROM orders WHERE id = ?', int(req.params.id));
  if (!o?.payment_id || mpKeys.mock) throw new HttpError(400, 'Este pedido no tiene un pago de Mercado Pago para consultar.');
  await orders.syncPaymentById(o.payment_id);
  res.json(orderDetail(o.id));
}));

// ── Productos ──────────────────────────────────────────────────
admin.get('/products', (req, res) => {
  const { q = '', category = '', visible = '' } = req.query;
  const where = [], p = [];
  if (q) { where.push('(p.name LIKE ? OR p.ref_code LIKE ? OR p.slug LIKE ?)'); p.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (category) { where.push('EXISTS (SELECT 1 FROM product_categories pc WHERE pc.product_id = p.id AND pc.category_id = ?)'); p.push(int(category)); }
  if (visible !== '') { where.push('p.visible = ?'); p.push(int(visible)); }
  const rows = all(`SELECT p.id, p.slug, p.name, p.ref_code, p.visible, p.featured, p.collection,
      (SELECT url FROM images WHERE product_id = p.id ORDER BY position LIMIT 1) AS image,
      (SELECT MIN(COALESCE(promo_price, price)) FROM variants WHERE product_id = p.id) AS price,
      (SELECT MAX(price) FROM variants WHERE product_id = p.id) AS list_price,
      (SELECT SUM(stock) FROM variants WHERE product_id = p.id) AS stock,
      (SELECT COUNT(*) FROM variants WHERE product_id = p.id AND stock IS NULL) AS unlimited,
      (SELECT COUNT(*) FROM variants WHERE product_id = p.id) AS variants
    FROM products p ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.visible DESC, p.position, p.id LIMIT 500`, ...p);
  res.json({ rows, categories: all('SELECT id, name FROM categories ORDER BY position, name') });
});

function productDetail(id) {
  const p = get('SELECT * FROM products WHERE id = ?', id);
  if (!p) throw new HttpError(404, 'No encontramos ese producto.');
  return {
    ...p,
    variants: all('SELECT * FROM variants WHERE product_id = ? ORDER BY position, id', id),
    images: all('SELECT id, url FROM images WHERE product_id = ? ORDER BY position, id', id).map((i) => i.url),
    imageColors: Object.fromEntries(all("SELECT url, color FROM images WHERE product_id = ? AND color <> ''", id).map((i) => [i.url, i.color])),
    categories: all('SELECT category_id FROM product_categories WHERE product_id = ?', id).map((r) => r.category_id),
    sold: get(`SELECT COALESCE(SUM(oi.qty),0) AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = ? AND o.status NOT IN ('pending_payment','cancelled','refunded')`, id).n,
  };
}
admin.get('/products/:id', (req, res) => res.json(productDetail(int(req.params.id))));

function saveProduct(id, b) {
  const name = String(b.name || '').trim();
  if (!name) throw new HttpError(422, 'El producto necesita un nombre.');
  const variants = Array.isArray(b.variants) ? b.variants : [];
  if (!variants.length) throw new HttpError(422, 'Agregá al menos una variante con precio.');
  for (const v of variants) if (!(int(v.price) > 0)) throw new HttpError(422, 'Cada variante necesita un precio mayor a cero.');
  return tx(() => {
    let slug = slugify(b.slug || name);
    const clash = get('SELECT id FROM products WHERE slug = ? AND id != ?', slug, id || 0);
    if (clash) slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
    const f = [name, slug, String(b.ref_code || ''), String(b.description || ''), String(b.collection || ''), b.visible ? 1 : 0, b.featured ? 1 : 0,
      b.free_shipping ? 1 : 0, Number(b.weight_kg) || 0.5, Number(b.height_cm) || 5, Number(b.width_cm) || 30, Number(b.depth_cm) || 30,
      String(b.seo_title || ''), String(b.seo_description || '')];
    if (id) {
      run(`UPDATE products SET name=?, slug=?, ref_code=?, description=?, collection=?, visible=?, featured=?, free_shipping=?, weight_kg=?,
           height_cm=?, width_cm=?, depth_cm=?, seo_title=?, seo_description=?, updated_at=datetime('now') WHERE id=?`, ...f, id);
    } else {
      const pos = get('SELECT COALESCE(MIN(position),0)-1 AS n FROM products').n;
      id = Number(run(`INSERT INTO products(name, slug, ref_code, description, collection, visible, featured, free_shipping, weight_kg,
           height_cm, width_cm, depth_cm, seo_title, seo_description, position) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, ...f, pos).lastInsertRowid);
    }
    run('DELETE FROM product_categories WHERE product_id = ?', id);
    for (const c of b.categories || []) run('INSERT OR IGNORE INTO product_categories VALUES(?,?)', id, int(c));
    const keep = [];
    variants.forEach((v, i) => {
      const vals = [String(v.color || '').trim(), String(v.size || '').trim().toUpperCase(), String(v.other || '').trim(), int(v.price),
        int(v.promo_price) && int(v.promo_price) < int(v.price) ? int(v.promo_price) : null,
        v.stock === '' || v.stock === null || v.stock === undefined ? null : Math.max(0, int(v.stock, 0)), String(v.sku || ''), String(v.barcode || ''), i];
      if (v.id && get('SELECT id FROM variants WHERE id = ? AND product_id = ?', int(v.id), id)) {
        run('UPDATE variants SET color=?, size=?, other=?, price=?, promo_price=?, stock=?, sku=?, barcode=?, position=? WHERE id=?', ...vals, int(v.id));
        keep.push(int(v.id));
      } else {
        keep.push(Number(run('INSERT INTO variants(color,size,other,price,promo_price,stock,sku,barcode,position,product_id) VALUES(?,?,?,?,?,?,?,?,?,?)', ...vals, id).lastInsertRowid));
      }
    });
    run(`DELETE FROM variants WHERE product_id = ? AND id NOT IN (${keep.map(() => '?').join(',')})`, id, ...keep);
    run('DELETE FROM images WHERE product_id = ?', id);
    const colorOf = b.imageColors && typeof b.imageColors === 'object' ? b.imageColors : {};
    (b.images || []).filter(Boolean).forEach((url, i) => run('INSERT INTO images(product_id, url, position, color) VALUES(?,?,?,?)', id, String(url), i, String(colorOf[url] || '').slice(0, 60)));
    invalidateCatalog();
    return id;
  });
}
admin.post('/products', (req, res) => res.json(productDetail(saveProduct(null, req.body || {}))));
admin.put('/products/:id', (req, res) => {
  if (!get('SELECT id FROM products WHERE id = ?', int(req.params.id))) throw new HttpError(404, 'No encontramos ese producto.');
  res.json(productDetail(saveProduct(int(req.params.id), req.body || {})));
});
admin.delete('/products/:id', onlyAdmin, (req, res) => {
  run('DELETE FROM products WHERE id = ?', int(req.params.id));
  invalidateCatalog();
  res.json({ ok: true });
});
admin.post('/products/bulk', (req, res) => {
  const ids = (req.body?.ids || []).map((x) => int(x)).filter(Boolean);
  const action = req.body?.action;
  if (!ids.length) throw new HttpError(400, 'Elegí al menos un producto.');
  if (action === 'delete' && req.admin?.role !== 'admin') throw new HttpError(403, 'Solo administración puede eliminar productos.');
  const ph = ids.map(() => '?').join(',');
  tx(() => {
    if (action === 'delete') run(`DELETE FROM products WHERE id IN (${ph})`, ...ids);
    else if (action === 'show') run(`UPDATE products SET visible = 1 WHERE id IN (${ph})`, ...ids);
    else if (action === 'hide') run(`UPDATE products SET visible = 0 WHERE id IN (${ph})`, ...ids);
    else if (action === 'feature') run(`UPDATE products SET featured = 1 WHERE id IN (${ph})`, ...ids);
    else if (action === 'unfeature') run(`UPDATE products SET featured = 0 WHERE id IN (${ph})`, ...ids);
    else if (action === 'discount') {
      const pct = Math.min(90, Math.max(1, int(req.body?.percent, 0)));
      run(`UPDATE variants SET promo_price = CAST(ROUND(price * (100 - ?) / 100.0, -2) AS INTEGER) WHERE product_id IN (${ph})`, pct, ...ids);
    } else if (action === 'clear-discount') run(`UPDATE variants SET promo_price = NULL WHERE product_id IN (${ph})`, ...ids);
    else if (action === 'category') {
      const cid = int(req.body?.category);
      for (const id of ids) run('INSERT OR IGNORE INTO product_categories VALUES(?,?)', id, cid);
    } else throw new HttpError(400, 'Acción desconocida.');
  });
  invalidateCatalog();
  res.json({ ok: true, count: ids.length });
});

// Edición rápida de stock y precio por variante (planilla de stock).
admin.get('/stock', (req, res) => {
  const q = String(req.query.q || '');
  res.json({ rows: all(`SELECT v.id, v.color, v.size, v.other, v.price, v.promo_price, v.stock, v.sku, p.id AS product_id, p.name, p.visible
    FROM variants v JOIN products p ON p.id = v.product_id ${q ? 'WHERE p.name LIKE ? OR v.sku LIKE ?' : ''}
    ORDER BY p.visible DESC, p.position, p.id, v.position LIMIT 2000`, ...(q ? [`%${q}%`, `%${q}%`] : [])) });
});
admin.patch('/variants/:id', (req, res) => {
  const v = get('SELECT * FROM variants WHERE id = ?', int(req.params.id));
  if (!v) throw new HttpError(404, 'No encontramos esa variante.');
  const b = req.body || {};
  const stock = 'stock' in b ? (b.stock === '' || b.stock === null ? null : Math.max(0, int(b.stock, 0))) : v.stock;
  const price = 'price' in b ? int(b.price, v.price) : v.price;
  const promo = 'promo_price' in b ? (int(b.promo_price) && int(b.promo_price) < price ? int(b.promo_price) : null) : v.promo_price;
  run('UPDATE variants SET stock=?, price=?, promo_price=? WHERE id=?', stock, price, promo, v.id);
  invalidateCatalog();
  res.json(get('SELECT * FROM variants WHERE id = ?', v.id));
});

// ── Categorías ─────────────────────────────────────────────────
admin.get('/categories', (req, res) => res.json(all(`SELECT c.*, (SELECT COUNT(*) FROM product_categories pc JOIN products p ON p.id = pc.product_id
  WHERE pc.category_id = c.id AND p.visible = 1) AS products FROM categories c ORDER BY position, name`)));
admin.post('/categories', (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) throw new HttpError(422, 'Escribí el nombre de la categoría.');
  const pos = get('SELECT COALESCE(MAX(position),0)+1 AS n FROM categories').n;
  run('INSERT INTO categories(name, slug, collection, position) VALUES(?,?,?,?)', name, slugify(name), String(req.body?.collection || ''), pos);
  invalidateCatalog();
  res.json({ ok: true });
});
admin.put('/categories/:id', (req, res) => {
  const b = req.body || {};
  run('UPDATE categories SET name=?, slug=?, collection=?, visible=?, position=? WHERE id=?', String(b.name), slugify(b.slug || b.name), String(b.collection || ''), b.visible ? 1 : 0, int(b.position, 0), int(req.params.id));
  invalidateCatalog();
  res.json({ ok: true });
});
admin.delete('/categories/:id', (req, res) => { run('DELETE FROM categories WHERE id = ?', int(req.params.id)); invalidateCatalog(); res.json({ ok: true }); });

// ── Clientes ───────────────────────────────────────────────────
// Listado de clientas con segmentos (se cruzan con los pedidos pagados por email).
function customersFiltered(q) {
  const table = customerTable(
    all('SELECT id, email, name, phone, created_at, marketing_opt_out, birthday FROM customers'),
    all('SELECT email, name, phone, total, status, paid_at, created_at FROM orders'),
  );
  const month = todayAR().slice(5, 7);
  const seg = String(q.seg || '');
  const term = String(q.q || '').trim().toLowerCase();
  let rows = table;
  if (seg === 'acepta') rows = rows.filter((c) => !c.optOut);
  else if (seg === 'baja') rows = rows.filter((c) => c.optOut);
  else if (seg === 'cumple') rows = rows.filter((c) => c.birthday?.startsWith(month));
  else if (SEGMENTS[seg]) rows = rows.filter((c) => c.segment === seg);
  if (term) rows = rows.filter((c) => c.name.toLowerCase().includes(term) || c.email.includes(term) || c.phone.toLowerCase().includes(term));
  const sort = { gasto: (a, b) => b.spent - a.spent, compras: (a, b) => b.orders - a.orders || b.spent - a.spent, nombre: (a, b) => a.name.localeCompare(b.name, 'es') }[q.sort]
    || (seg === 'cumple' && !q.sort && ((a, b) => a.birthday.localeCompare(b.birthday)))
    || ((a, b) => String(b.last_paid || b.last_order || b.created_at || '').localeCompare(String(a.last_paid || a.last_order || a.created_at || '')));
  rows.sort(sort);
  const counts = Object.fromEntries(Object.keys(SEGMENTS).map((k) => [k, table.filter((c) => c.segment === k).length]));
  counts.acepta = table.filter((c) => !c.optOut).length; counts.baja = table.length - counts.acepta;
  counts.cumple = table.filter((c) => c.birthday?.startsWith(month)).length;
  return { table, rows, counts };
}
admin.get('/customers', (req, res) => {
  const { table, rows, counts } = customersFiltered(req.query);
  const per = 100, page = Math.max(1, int(req.query.page, 1));
  res.json({
    rows: rows.slice((page - 1) * per, page * per).map(({ paidDates, ...c }) => ({ ...c, label: SEGMENTS[c.segment]?.label })),
    total: rows.length, all: table.length, page, per, counts, segments: SEGMENTS,
  });
});
admin.get('/customers.csv', (req, res) => {
  const { rows } = customersFiltered(req.query);
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['nombre', 'email', 'telefono', 'compras', 'total_comprado', 'primera_compra', 'ultima_compra', 'segmento', 'acepta_emails', 'cumpleanos'];
  const lines = rows.map((c) => [c.name, c.email, c.phone, c.orders, c.spent, (c.first_paid || '').slice(0, 10), (c.last_paid || '').slice(0, 10), SEGMENTS[c.segment]?.label || '', c.optOut ? 'no' : 'sí', (c.birthday || '').split('-').reverse().join('/')].map(esc).join(';'));
  const seg = /^[a-z_]+$/.test(String(req.query.seg || '')) ? '-' + req.query.seg : '';
  res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', `attachment; filename="clientas-samadhi${seg}.csv"`);
  res.send('\ufeff' + [head.join(';'), ...lines].join('\n'));
});
admin.get('/customers/:id', (req, res) => {
  const c = get('SELECT * FROM customers WHERE id = ?', int(req.params.id));
  if (!c) throw new HttpError(404, 'No encontramos esa clienta.');
  res.json({ ...c, password_hash: undefined, active: !!c.password_hash, hasPhoto: !!photoAt(c.id), orders: all('SELECT id, number, total, status, created_at FROM orders WHERE customer_id = ? ORDER BY id DESC', c.id), tryons: tryon.tryonPeople({ days: 365, customerId: c.id }).recent });
});
admin.put('/customers/:id', (req, res) => {
  run('UPDATE customers SET notes = ? WHERE id = ?', String(req.body?.notes || ''), int(req.params.id));
  res.json({ ok: true });
});
// Link por email para que elija su clave (o active la cuenta). Dura 48 horas.
admin.post('/customers/:id/access-link', wrap(async (req, res) => {
  const c = get('SELECT id, email, name, password_hash FROM customers WHERE id = ?', int(req.params.id));
  if (!c) throw new HttpError(404, 'No encontramos esa clienta.');
  const status = await sendAccessLink('customer', c, { hours: 48 });
  if (status === null) throw new HttpError(429, 'Ya se le mandó un link hace un momento, o van 5 en el día. Pedile que revise también la carpeta de spam.');
  if (status !== 'enviado') throw new HttpError(502, `El email no salió (${status}). Probá más tarde o ponele una clave nueva.`);
  res.json({ ok: true });
}));
admin.put('/customers/:id/password', onlyAdmin, (req, res) => {
  const c = get('SELECT id FROM customers WHERE id = ?', int(req.params.id));
  if (!c) throw new HttpError(404, 'No encontramos esa clienta.');
  checkLength(req.body?.password);
  setCustomerPassword(c.id, req.body.password);
  res.json({ ok: true });
});

// ── Cupones ────────────────────────────────────────────────────
admin.get('/coupons', (req, res) => res.json(all('SELECT * FROM coupons ORDER BY id DESC')));
function couponVals(b) {
  const code = String(b.code || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) throw new HttpError(422, 'El código va de 3 a 30 letras o números, sin espacios.');
  if (!['percent', 'fixed', 'free_shipping'].includes(b.kind)) throw new HttpError(422, 'Elegí el tipo de descuento.');
  return [code, b.kind, int(b.value, 0), int(b.min_subtotal, 0), int(b.max_uses), b.starts_at || null, b.ends_at || null, b.active ? 1 : 0];
}
admin.post('/coupons', (req, res) => {
  try { run('INSERT INTO coupons(code, kind, value, min_subtotal, max_uses, starts_at, ends_at, active) VALUES(?,?,?,?,?,?,?,?)', ...couponVals(req.body || {})); }
  catch (e) { if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'Ya existe un cupón con ese código.'); throw e; }
  res.json({ ok: true });
});
admin.put('/coupons/:id', (req, res) => {
  run('UPDATE coupons SET code=?, kind=?, value=?, min_subtotal=?, max_uses=?, starts_at=?, ends_at=?, active=? WHERE id=?', ...couponVals(req.body || {}), int(req.params.id));
  res.json({ ok: true });
});
admin.delete('/coupons/:id', (req, res) => { run('DELETE FROM coupons WHERE id = ?', int(req.params.id)); res.json({ ok: true }); });

// ── Banners ────────────────────────────────────────────────────
admin.get('/banners', (req, res) => res.json(all('SELECT * FROM banners ORDER BY position, id')));
function bannerVals(b) {
  if (!String(b.title || '').trim()) throw new HttpError(422, 'El banner necesita un título.');
  if (!String(b.image_url || '').trim()) throw new HttpError(422, 'El banner necesita una foto.');
  return [b.eyebrow || '', b.title, b.subtitle || '', b.cta_label || '', b.cta_link || '', b.image_url, String(b.video_url || '').trim(), b.tone === 'light' ? 'light' : 'dark', b.active ? 1 : 0];
}
admin.post('/banners', (req, res) => {
  const pos = get('SELECT COALESCE(MAX(position),0)+1 AS n FROM banners').n;
  run('INSERT INTO banners(eyebrow,title,subtitle,cta_label,cta_link,image_url,video_url,tone,active,position) VALUES(?,?,?,?,?,?,?,?,?,?)', ...bannerVals(req.body || {}), pos);
  invalidateCatalog();
  res.json({ ok: true });
});
admin.put('/banners/:id', (req, res) => {
  run('UPDATE banners SET eyebrow=?,title=?,subtitle=?,cta_label=?,cta_link=?,image_url=?,video_url=?,tone=?,active=? WHERE id=?', ...bannerVals(req.body || {}), int(req.params.id));
  invalidateCatalog();
  res.json({ ok: true });
});
admin.post('/banners/order', (req, res) => {
  tx(() => (req.body?.ids || []).forEach((id, i) => run('UPDATE banners SET position = ? WHERE id = ?', i, int(id))));
  invalidateCatalog();
  res.json({ ok: true });
});
admin.delete('/banners/:id', (req, res) => { run('DELETE FROM banners WHERE id = ?', int(req.params.id)); invalidateCatalog(); res.json({ ok: true }); });

// ── Configuración ──────────────────────────────────────────────
admin.get('/settings', onlyAdmin, (req, res) => {
  res.json({
    store: getSetting('store'), shipping: getSetting('shipping'), checkout: getSetting('checkout'), payments: getSetting('payments'),
    integrations: {
      publicUrl: config.publicUrl,
      webhookUrl: `${config.publicUrl}/api/webhooks/mercadopago`,
      mercadopago: mpKeys.mock ? 'prueba' : 'conectado',
      webhookSecret: !!mpKeys.webhookSecret,
      mpKeys: mpKeysStatus(),
      correo: { ...correoKeysStatus(), tarifasDesde: TARIFAS_DESDE },
      email: config.mail.smtpUrl || config.mail.resendKey ? 'conectado' : 'sin configurar',
      sessionSecret: !config.ephemeralSecret,
    },
  });
});
admin.put('/settings', onlyAdmin, (req, res) => {
  const b = req.body || {};
  for (const key of ['store', 'shipping', 'checkout', 'payments']) if (b[key]) setSetting(key, { ...getSetting(key), ...b[key] });
  invalidateCatalog();
  res.json({ ok: true });
});
admin.put('/integrations/mercadopago', onlyAdmin, wrap(async (req, res) => {
  const accessToken = String(req.body?.accessToken || '').trim(), webhookSecret = String(req.body?.webhookSecret || '').trim();
  if (!accessToken && !webhookSecret) throw new HttpError(422, 'Pegá el Access Token o la clave secreta.');
  if (accessToken && !/^(APP_USR|TEST)-[\w-]{20,}$/.test(accessToken)) throw new HttpError(422, 'Ese no parece un Access Token: empieza con APP_USR- y es largo. No es la Public Key ni el Client Secret.');
  if (webhookSecret && (/^(APP_USR|TEST)-/.test(webhookSecret) || !/^\S{16,200}$/.test(webhookSecret))) throw new HttpError(422, 'Esa no parece la clave secreta: está en Tus integraciones → Webhooks, después de guardar la dirección.');
  const { account } = accessToken ? await mp.checkAccessToken(accessToken) : {};
  saveMpKeys({ accessToken, webhookSecret, account }, req.admin.email);
  res.json(mpKeysStatus());
}));
admin.get('/integrations/mercadopago/cuotas', onlyAdmin, wrap(async (req, res) => {
  if (mpKeys.mock) throw new HttpError(409, 'Primero conectá Mercado Pago.');
  try { res.json(await mp.interestFreeCheck(Math.max(2, Number(getSetting('payments').installments) || 3))); }
  catch (e) { throw new HttpError(502, e.message); }
}));
admin.delete('/integrations/mercadopago', onlyAdmin, (req, res) => { clearMpKeys(); res.json(mpKeysStatus()); });
admin.put('/integrations/correo', onlyAdmin, wrap(async (req, res) => {
  const t = (k) => String(req.body?.[k] || '').trim();
  const k = { apiUser: t('apiUser'), apiPassword: t('apiPassword'), customerId: t('customerId').replace(/\D/g, ''), email: t('email'), password: String(req.body?.password || '') };
  if (!k.apiUser || !k.apiPassword) throw new HttpError(422, 'Pegá el usuario y la contraseña de la API que te dio Correo Argentino.');
  if (!k.customerId && !(k.email && k.password)) throw new HttpError(422, 'Falta el número de cliente de MiCorreo, o el email y la contraseña con los que entrás a MiCorreo.');
  try { k.customerId = await correo.checkKeys(k); } catch (err) { throw new HttpError(422, /timeout|abort|fetch failed/i.test(err.message) ? 'Correo Argentino no respondió. Probá de nuevo en unos minutos.' : err.message); }
  saveCorreoKeys(k, req.admin.email);
  invalidateCatalog();
  res.json(correoKeysStatus());
}));
admin.delete('/integrations/correo', onlyAdmin, (req, res) => { clearCorreoKeys(); invalidateCatalog(); res.json(correoKeysStatus()); });
admin.post('/integrations/correo/test', onlyAdmin, wrap(async (req, res) => {
  const cp = String(req.body?.cp || '').replace(/\D/g, '').slice(0, 4);
  try { res.json(await correo.quote({ cp, items: [{ qty: 1, unit_price: 50000, weight_kg: 0.5, height_cm: 5, width_cm: 30, depth_cm: 30 }] })); } catch (err) { throw new HttpError(400, err.message); }
}));
admin.get('/webhooks', onlyAdmin, (req, res) => res.json(all('SELECT * FROM webhook_log ORDER BY id DESC LIMIT 60')));

// ── Importar y subir fotos ─────────────────────────────────────
admin.post('/import', onlyAdmin, raw({ type: () => true, limit: '20mb' }), (req, res) => {
  if (!req.body?.length) throw new HttpError(400, 'Elegí el archivo CSV que exportaste de Tiendanube.');
  const stats = importTiendanube(req.body, '');
  seedBannersIfEmpty();
  invalidateCatalog();
  res.json(stats);
});
admin.post('/import/tiendanube-ventas', onlyAdmin, (req, res) => {
  res.json(importTiendanubeSales(req.body || {}));
});
admin.get('/import/tiendanube-ventas', onlyAdmin, (req, res) => res.json(importedSummary()));
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif' };
admin.post('/uploads', raw({ type: Object.keys(EXT), limit: '12mb' }), (req, res) => {
  const ext = EXT[req.get('content-type')];
  if (!ext || !req.body?.length) throw new HttpError(400, 'Subí una foto en JPG, PNG o WebP de hasta 12 MB.');
  const name = `${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}.${ext}`;
  saveFile(name, req.get('content-type'), req.body);
  res.json({ url: `/uploads/${name}` });
});

// ── Usuarios del panel ─────────────────────────────────────────
admin.get('/users', onlyAdmin, (req, res) => res.json({ users: all('SELECT id, email, name, role, created_at FROM admin_users ORDER BY id'), roles: ROLES }));
admin.post('/users', onlyAdmin, (req, res) => {
  const { email, password, name, role } = req.body || {};
  if (!isEmail(email)) throw new HttpError(422, 'Revisá el email.');
  try { createAdmin(email, password, name || '', role || 'manager'); } catch (e) { if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'Ese email ya tiene acceso.'); throw e; }
  res.json({ ok: true });
});
admin.delete('/users/:id', onlyAdmin, (req, res) => {
  if (int(req.params.id) === req.admin.id) throw new HttpError(400, 'No podés quitarte el acceso a vos misma.');
  run('DELETE FROM admin_users WHERE id = ?', int(req.params.id));
  res.json({ ok: true });
});
admin.put('/users/:id', onlyAdmin, (req, res) => {
  const id = int(req.params.id), role = req.body?.role;
  if (!ROLES[role]) throw new HttpError(422, 'Elegí un rol válido.');
  if (id === req.admin.id && role !== 'admin') throw new HttpError(400, 'No podés sacarte el rol de administración a vos misma.');
  run('UPDATE admin_users SET role = ? WHERE id = ?', role, id);
  res.json({ ok: true });
});
admin.put('/users/:id/password', onlyAdmin, (req, res) => {
  const id = int(req.params.id);
  if (id === req.admin.id) throw new HttpError(400, 'Para cambiar tu propia clave usá "Cambiar mi contraseña".');
  if (!get('SELECT id FROM admin_users WHERE id = ?', id)) throw new HttpError(404, 'No encontramos ese usuario.');
  checkLength(req.body?.password);
  setStaffPassword(id, req.body.password);
  res.json({ ok: true });
});
admin.post('/me/password', (req, res) => {
  const u = get('SELECT * FROM admin_users WHERE id = ?', req.admin.id);
  if (!checkPassword(req.body?.current, u.password_hash)) throw new HttpError(400, 'La contraseña actual no coincide.');
  checkLength(req.body?.next);
  setStaffPassword(u.id, req.body.next);
  setSession(res, u); // la sesión de este dispositivo sigue; las demás se cierran
  res.json({ ok: true });
});

// ── Emails automáticos y carritos ──────────────────────────
import { TEMPLATES, GROUPS, sampleContext, render as renderEmail, defaultsOf, EDIT_VARS, EDIT_FIELDS } from '../lib/email-templates.js';
import { emailSettings, sendTemplate, recentLog, storeCtx } from '../lib/mail.js';
import { listCarts } from '../lib/carts.js';

function emailSample() {
  const items = all(`SELECT p.name, (SELECT url FROM images WHERE product_id = p.id ORDER BY position LIMIT 1) AS image,
      (SELECT COALESCE(promo_price, price) FROM variants WHERE product_id = p.id LIMIT 1) AS unit_price,
      (SELECT TRIM(color || ' · Talle ' || size) FROM variants WHERE product_id = p.id LIMIT 1) AS variant_label
    FROM products p WHERE p.visible = 1 AND p.featured = 1 LIMIT 2`).map((i) => ({ ...i, qty: 1, image: (i.image || '').replace(/-1024-1024\.webp$/, '-320-0.webp') }));
  const store = storeCtx();
  const c = sampleContext(store, items.length ? { items } : {});
  const p = getSetting('payments');
  c.transfer = { holder: p.bankHolder || 'Titular', bank: p.bankName || 'Banco', cbu: p.bankCbu || '—', alias: p.bankAlias || '—', hours: p.transferHours || 48, discount: p.transferDiscount || 10 };
  const sh = getSetting('shipping');
  c.pickup = { address: sh.pickupAddress || 'Nuestro local', hours: sh.pickupHours };
  return c;
}
admin.get('/emails', onlyAdmin, (req, res) => {
  const s = emailSettings();
  res.json({
    templates: Object.entries(TEMPLATES).map(([key, t]) => ({ key, label: t.label, group: t.group, to: t.to, when: t.when, marketing: !!t.marketing, enabled: !!s.enabled[key], edited: !!s.custom[key] })),
    groups: GROUPS, settings: { ...s, enabled: undefined }, smtp: !!(config.mail.smtpUrl || config.mail.resendKey), staffFallback: config.mail.storeNotify || '', log: recentLog(60),
  });
});
admin.put('/emails', onlyAdmin, (req, res) => {
  const cur = emailSettings();
  const b = req.body || {};
  const num = (k, min, max) => (b[k] === undefined ? cur[k] : Math.min(max, Math.max(min, Number(b[k]) || cur[k])));
  setSetting('emails', {
    enabled: { ...cur.enabled, ...(b.enabled || {}) },
    paymentReminderHours: num('paymentReminderHours', 1, 168), transferReminderHoursBefore: num('transferReminderHoursBefore', 1, 72),
    pickupReminderDays: num('pickupReminderDays', 1, 30), cartReminder1Hours: num('cartReminder1Hours', 1, 72), cartReminder2Hours: num('cartReminder2Hours', 2, 240),
    staffEmails: b.staffEmails === undefined ? cur.staffEmails : String(b.staffEmails).slice(0, 500),
    custom: cur.custom,
  });
  res.json({ ok: true });
});
admin.get('/emails/preview/:key', onlyAdmin, (req, res) => {
  if (!TEMPLATES[req.params.key]) throw new HttpError(404, 'No existe ese email.');
  res.json(renderEmail(req.params.key, emailSample(), emailSettings().custom[req.params.key]));
});
// Editor de textos de cada email
admin.get('/emails/edit/:key', onlyAdmin, (req, res) => {
  if (!TEMPLATES[req.params.key]) throw new HttpError(404, 'No existe ese email.');
  res.json({ defaults: defaultsOf(req.params.key, emailSample()), custom: emailSettings().custom[req.params.key] || {}, vars: EDIT_VARS });
});
const cleanCustom = (b = {}) => { const o = {}; for (const k of EDIT_FIELDS) { const v = String(b[k] ?? '').slice(0, k === 'intro' || k === 'note' ? 3000 : 200); if (v.trim()) o[k] = v; } return o; };
admin.post('/emails/preview/:key', onlyAdmin, (req, res) => {
  if (!TEMPLATES[req.params.key]) throw new HttpError(404, 'No existe ese email.');
  res.json(renderEmail(req.params.key, emailSample(), cleanCustom(req.body)));
});
admin.put('/emails/custom/:key', onlyAdmin, (req, res) => {
  if (!TEMPLATES[req.params.key]) throw new HttpError(404, 'No existe ese email.');
  const s = getSetting('emails'); const custom = { ...(s.custom || {}) }; const c = cleanCustom(req.body);
  if (Object.keys(c).length) custom[req.params.key] = c; else delete custom[req.params.key];
  setSetting('emails', { ...s, custom });
  res.json({ ok: true, edited: !!custom[req.params.key] });
});
admin.post('/emails/test', onlyAdmin, wrap(async (req, res) => {
  const key = req.body?.key, to = String(req.body?.to || req.admin.email);
  if (key !== 'all' && !TEMPLATES[key]) throw new HttpError(404, 'No existe ese email.');
  if (!isEmail(to)) throw new HttpError(422, 'Revisá el email de destino.');
  const keys = key === 'all' ? Object.keys(TEMPLATES) : [key];
  const out = [];
  for (const k of keys) out.push(await sendTemplate(k, to, emailSample(), { force: true }));
  res.json({ status: out[0], sent: keys.length, statuses: out });
}));
admin.get('/emails/log/:id', onlyAdmin, (req, res) => {
  const r = get('SELECT * FROM email_log WHERE id = ?', int(req.params.id));
  if (!r) throw new HttpError(404, 'No encontramos ese email.');
  res.json(r);
});
admin.get('/carts', (req, res) => {
  const rows = listCarts();
  const by = (s) => rows.filter((c) => c.status === s);
  res.json({
    rows,
    stats: { active: by('active').length, reminded: rows.filter((c) => c.reminders > 0).length, recovered: rows.filter((c) => c.status === 'converted' && c.reminders > 0).length,
      activeValue: by('active').reduce((a, c) => a + c.subtotal, 0) },
  });
});
admin.post('/emails/run', onlyAdmin, wrap(async (req, res) => {
  const { runJobs } = await import('../lib/jobs.js');
  res.json(await runJobs());
}));

// ── Lince / Dragonfish ─────────────────────────────────────────
admin.get('/lince', (req, res) => res.json(lince.status()));
admin.post('/lince/sync', wrap(async (req, res) => res.json(await lince.syncNow(`panel · ${req.admin.email}`))));
admin.post('/lince/orders/:id/loaded', (req, res) => res.json(lince.markLoaded(int(req.params.id), req.admin.email)));
admin.put('/lince', onlyAdmin, (req, res) => {
  const b = req.body || {}, cur = lince.linceSettings();
  setSetting('lince', {
    autoMinutes: b.autoMinutes === undefined ? cur.autoMinutes : Math.min(1440, Math.max(5, int(b.autoMinutes, cur.autoMinutes))),
    updatePrices: b.updatePrices === undefined ? cur.updatePrices : !!b.updatePrices,
  });
  res.json({ ok: true });
});

// ── Estadísticas ───────────────────────────────────────────────
// Las ventas importadas de Tiendanube traen el nombre con la variante ("VESTIDO SAMI (Beige, M)") y sin id de prenda:
// se cruzan con el catálogo por nombre, sin mayúsculas, acentos ni lo que va entre paréntesis.
const baseName = (n) => String(n || '').replace(/\s*\([^)]*\)\s*$/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
function productMatcher() {
  const rows = all('SELECT id, name, (SELECT url FROM images i WHERE i.product_id = p.id ORDER BY position, id LIMIT 1) AS image FROM products p');
  const byName = new Map(rows.map((p) => [baseName(p.name), p]));
  const byId = new Map(rows.map((p) => [p.id, p]));
  return (item) => (item.product_id && byId.get(item.product_id)) || byName.get(baseName(item.name)) || null;
}
const prettyName = (n) => { const b = String(n || '').replace(/\s*\([^)]*\)\s*$/, '').trim(); return b === b.toUpperCase() ? b.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : b; };

admin.get('/stats', (req, res) => {
  const r = resolveRange(req.query.from, req.query.to);
  // Un día de margen por el huso horario; los pedidos más viejos sólo sirven para saber si la clienta es nueva.
  const since = r.prevFrom.replace(/$/, ' 00:00:00');
  const cats = new Map();
  for (const x of all('SELECT pc.product_id, c.name FROM product_categories pc JOIN categories c ON c.id = pc.category_id')) {
    if (!cats.has(x.product_id)) cats.set(x.product_id, []);
    cats.get(x.product_id).push(x.name);
  }
  const orders = all(`SELECT id, number, status, email, total, subtotal, discount, shipping_cost, coupon_code, payment_method, shipping_method,
      json_extract(shipping_address, '$.provincia') AS provincia, created_at, paid_at FROM orders`).map((o) => ({ ...o, items: [] }));
  const byId = new Map(orders.map((o) => [o.id, o]));
  const match = productMatcher();
  for (const i of all(`SELECT oi.order_id, oi.product_id, oi.name, oi.image, oi.qty, oi.unit_price FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE COALESCE(o.paid_at, o.created_at) >= datetime(?, '-1 day')`, since)) {
    const m = match(i), pid = i.product_id || m?.id || null;
    byId.get(i.order_id)?.items.push({ ...i, product_id: pid, name: m?.name || prettyName(i.name), image: (i.image || m?.image || '').replace(/-1024-1024\.webp$/, '-320-0.webp'), categories: cats.get(pid) || [] });
  }
  // Recuperado es el que se pagó: una bolsa que quedó en un pedido sin pagar no suma.
  const carts = all(`SELECT c.created_at, c.updated_at, c.reminders, c.subtotal,
      CASE WHEN c.status = 'converted' AND o.id IS NOT NULL AND o.paid_at IS NULL THEN 'unpaid' ELSE c.status END AS status
    FROM carts c LEFT JOIN orders o ON o.id = c.order_id`);
  res.json(computeStats({ orders, carts, from: r.from, to: r.to }));
});

admin.get('/embudo', onlyAdmin, (req, res) => res.json(funnelReport(req.query)));

// ── Contenido: preguntas frecuentes, textos legales, reseñas y arrepentimientos ──
admin.get('/content', onlyAdmin, (req, res) => res.json({ ...content.contentSettings(), google: { connected: !!(config.google.placesKey && config.google.placeId) } }));
admin.put('/content', onlyAdmin, (req, res) => { content.saveContent(req.body || {}); invalidateCatalog(); res.json({ ok: true }); });
admin.get('/withdrawals', (req, res) => res.json(content.listWithdrawals()));
admin.put('/withdrawals/:id', (req, res) => { content.setWithdrawalStatus(int(req.params.id), req.body?.status); res.json({ ok: true }); });

// ── Probador virtual ──
admin.get('/tryon', wrap(async (req, res) => res.json({ settings: tryon.tryonSettings(), hidden: tryon.hiddenCategories(), mock: tryon.tryonMock(), stats: tryon.tryonStats(), garmentsOn: get("SELECT COUNT(*) n FROM tryon_garments WHERE status = 'aprobada'").n, segmentation: await clothSeg.available(),
  categories: all('SELECT id, name FROM categories WHERE visible = 1 ORDER BY position, name') })));
admin.put('/tryon', onlyAdmin, (req, res) => {
  const b = req.body || {}, cur = tryon.tryonSettings();
  setSetting('tryon', {
    enabled: b.enabled === undefined ? cur.enabled : !!b.enabled,
    dailyLimit: b.dailyLimit === undefined ? cur.dailyLimit : Math.min(5000, Math.max(1, int(b.dailyLimit, cur.dailyLimit))),
    perHour: b.perHour === undefined ? cur.perHour : Math.min(1000, Math.max(1, int(b.perHour, cur.perHour))),
    mode: ['performance', 'balanced', 'quality'].includes(b.mode) ? b.mode : cur.mode,
    engine: ['samadhi', 'fashn', 'gemini'].includes(b.engine) ? b.engine : cur.engine,
    hiddenCategories: Array.isArray(b.hiddenCategories) ? b.hiddenCategories.map(Number) : cur.hiddenCategories,
    requireLogin: b.requireLogin === undefined ? cur.requireLogin : !!b.requireLogin,
  });
  invalidateCatalog();
  res.json({ ok: true });
});

// Prendas del probador propio.
admin.get('/tryon/people', (req, res) => { const r = tryon.tryonPeople({ days: req.query.days, q: String(req.query.q || '').slice(0, 80), customerId: req.query.customer ? int(req.query.customer) : null }); const last = tryonMail.lastFollowups(); r.people.forEach((x) => (x.mailed = last[x.customer_id] || null)); res.json(r); });
// Email "Lo que te probaste"
admin.get('/tryon/followup/:id', (req, res) => res.json(tryonMail.followupDraft(int(req.params.id))));
admin.post('/tryon/followup/preview', (req, res) => res.json(tryonMail.followupPreview(req.body || {})));
admin.post('/tryon/followup', wrap(async (req, res) => res.json(await tryonMail.sendFollowup(req.body || {}, req.admin))));
admin.get('/tryon/garments', (req, res) => res.json(probador.adminGarments()));
admin.put('/tryon/garments/:id', (req, res) => { probador.setGarment(int(req.params.id), req.body || {}); invalidateCatalog(); res.json({ ok: true }); });
admin.post('/tryon/garments/:id', express_json_big, (req, res) => { const r = probador.saveGarment(int(req.params.id), req.body || {}); invalidateCatalog(); res.json(r); });
// Las fotos de Tiendanube no permiten leer sus píxeles desde otro dominio: el panel las pide a través de la tienda.
admin.get('/img-proxy', wrap(async (req, res) => {
  const u = String(req.query.u || '');
  if (!/^https:\/\/acdn(-us)?\.mitiendanube\.com\//.test(u)) throw new HttpError(400, 'Sólo fotos del catálogo.');
  const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new HttpError(502, 'No pudimos traer la foto.');
  res.set('Content-Type', r.headers.get('content-type') || 'image/webp');
  res.set('Cache-Control', 'private, max-age=3600');
  res.send(Buffer.from(await r.arrayBuffer()));
}));

// Copia las fotos del catálogo que siguen en Tiendanube a la base de la tienda, por tandas.
admin.get('/fotos-tn', onlyAdmin, (req, res) => res.json(fotosTn.status()));
admin.post('/fotos-tn/copiar', onlyAdmin, wrap(async (req, res) => {
  const b = req.body || {};
  const r = await fotosTn.copyBatch(int(b.limit, 20), { part: int(b.part, 0), parts: int(b.parts, 1) });
  invalidateCatalog();
  res.json(r);
}));

// Máscara de la prenda con el modelo de recorte de ropa (si está instalado en el servidor).
admin.get('/tryon/mask/:id', wrap(async (req, res) => {
  if (!(await clothSeg.available())) throw new HttpError(501, 'El recorte automático no está instalado en el servidor.');
  const imgs = all('SELECT url FROM images WHERE product_id = ? ORDER BY position', int(req.params.id));
  const im = imgs[int(req.query.image, 0)];
  if (!im) throw new HttpError(404, 'No encontramos esa foto.');
  const kind = ['top', 'bottom', 'full'].includes(req.query.kind) ? req.query.kind : 'top';
  const url = /^https?:/.test(im.url) ? im.url.replace(/-\d+-\d+\.(webp|jpg|png)$/, '-1024-1024.$1') : `${config.publicUrl}${im.url}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new HttpError(502, 'No pudimos traer la foto.');
  const buf = Buffer.from(await r.arrayBuffer());
  const m = await clothSeg.garmentMask(buf, kind);
  res.set('Content-Type', 'image/png').set('Cache-Control', 'private, max-age=600').send(m.png);
}));

// ── Promociones por email ──────────────────────────────────────
admin.get('/sale', onlyAdmin, (req, res) => res.json({ ...saleSettings(), live: !!saleLive(), today: todayAR() }));
admin.put('/sale', onlyAdmin, (req, res) => { const s = saveSale(req.body); invalidateCatalog(); res.json(s); });
admin.get('/promos', onlyAdmin, (req, res) => res.json(promos.overview()));
admin.get('/promos/:id', onlyAdmin, (req, res) => res.json(promos.campaign(int(req.params.id))));
admin.post('/promos', onlyAdmin, (req, res) => res.json(promos.saveCampaign(null, req.body)));
admin.put('/promos/limit', onlyAdmin, (req, res) => res.json(promos.saveLimit(req.body?.dailyLimit)));
admin.put('/promos/:id', onlyAdmin, (req, res) => res.json(promos.saveCampaign(int(req.params.id), req.body)));
admin.delete('/promos/:id', onlyAdmin, (req, res) => res.json(promos.deleteCampaign(int(req.params.id))));
admin.post('/promos/preview', onlyAdmin, (req, res) => res.json(promos.preview(req.body)));
admin.post('/promos/audience', onlyAdmin, (req, res) => res.json({ count: promos.audience(req.body).length }));
admin.post('/promos/test', onlyAdmin, wrap(async (req, res) => res.json(await promos.sendTest(req.body, String(req.body?.to || req.admin.email)))));
admin.post('/promos/:id/send', onlyAdmin, wrap(async (req, res) => res.json(await promos.startCampaign(int(req.params.id), int(req.body?.expected, -1)))));
admin.post('/promos/:id/pause', onlyAdmin, (req, res) => res.json(promos.pauseCampaign(int(req.params.id))));

// ── CRM: emails que recibieron las clientas ────────────────────
admin.get('/crm/emails', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const tpl = String(req.query.template || '');
  const st = String(req.query.status || '');
  const where = [], p = [];
  if (q) { where.push('(lower(l.to_email) LIKE ? OR lower(l.subject) LIKE ?)'); p.push(`%${q}%`, `%${q}%`); }
  if (TEMPLATES[tpl]) { where.push('l.template = ?'); p.push(tpl); }
  if (st === 'error') where.push("l.status LIKE 'error%'");
  else if (st) { where.push('l.status = ?'); p.push(st); }
  const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const per = 50, page = Math.max(1, int(req.query.page, 1));
  const total = get(`SELECT COUNT(*) AS n FROM email_log l ${W}`, ...p).n;
  const rows = all(`SELECT l.id, l.at, l.template, l.to_email, l.subject, l.status, l.order_id, c.id AS customer_id, c.name AS customer_name, o.number AS order_number
      FROM email_log l LEFT JOIN customers c ON c.email = lower(l.to_email) LEFT JOIN orders o ON o.id = l.order_id ${W} ORDER BY l.id DESC LIMIT ? OFFSET ?`, ...p, per, (page - 1) * per);
  const last30 = all("SELECT status, COUNT(*) AS n FROM email_log WHERE at >= datetime('now','-30 days') GROUP BY status");
  const byTpl = all("SELECT template, COUNT(*) AS n FROM email_log WHERE at >= datetime('now','-30 days') GROUP BY template ORDER BY n DESC");
  const people = get('SELECT COUNT(*) AS n, SUM(marketing_opt_out) AS baja FROM customers');
  res.json({
    rows: rows.map((r) => ({ ...r, label: TEMPLATES[r.template]?.label || (r.template === 'promo' ? 'Promoción' : r.template) })), total, page, per,
    templates: Object.entries(TEMPLATES).map(([key, t]) => ({ key, label: t.label })),
    stats: {
      sent30: last30.filter((r) => r.status === 'enviado' || String(r.status).startsWith('enviado')).reduce((a, r) => a + r.n, 0),
      errors30: last30.filter((r) => String(r.status).startsWith('error')).reduce((a, r) => a + r.n, 0),
      total30: last30.reduce((a, r) => a + r.n, 0),
      byTemplate: byTpl.map((r) => ({ label: TEMPLATES[r.template]?.label || (r.template === 'promo' ? 'Promoción' : r.template), value: r.n, count: r.n })),
      customers: people.n, optOut: people.baja || 0,
    },
  });
});
admin.get('/crm/emails/:id', (req, res) => {
  const r = get('SELECT id, at, template, to_email, subject, status, html FROM email_log WHERE id = ?', int(req.params.id));
  if (!r) throw new HttpError(404, 'No encontramos ese email.');
  res.json(r);
});

// ── Medición: Google Analytics y Google Tag Manager ────────────
const GA4_RE = /^G-[A-Z0-9]{4,15}$/, GTM_RE = /^GTM-[A-Z0-9]{4,12}$/, PIXEL_RE = /^\d{10,20}$/;
admin.get('/tracking', onlyAdmin, (req, res) => res.json({ ...getSetting('tracking'), publicUrl: config.publicUrl }));
admin.put('/tracking', onlyAdmin, (req, res) => {
  const b = req.body || {};
  const ga4Id = String(b.ga4Id || '').trim().toUpperCase(), gtmId = String(b.gtmId || '').trim().toUpperCase(), metaPixelId = String(b.metaPixelId || '').trim();
  if (ga4Id && !GA4_RE.test(ga4Id)) throw new HttpError(400, 'El ID de Google Analytics empieza con G- (por ejemplo G-AB12CD34EF).');
  if (gtmId && !GTM_RE.test(gtmId)) throw new HttpError(400, 'El ID de Tag Manager empieza con GTM- (por ejemplo GTM-AB12CDE).');
  if (metaPixelId && !PIXEL_RE.test(metaPixelId)) throw new HttpError(400, 'El ID del píxel de Meta son sólo números (por ejemplo 123456789012345).');
  setSetting('tracking', { ga4Id, gtmId, metaPixelId, ecommerce: b.ecommerce !== false });
  invalidateCatalog();
  res.json({ ok: true, ga4Id, gtmId, metaPixelId });
});

// ── Estadísticas para vender más ───────────────────────────────
const soldItems = () => all(`SELECT oi.product_id, oi.name, oi.variant_label, oi.qty, oi.unit_price, o.paid_at FROM order_items oi JOIN orders o ON o.id = oi.order_id
    WHERE o.paid_at IS NOT NULL AND o.status IN ('paid','preparing','ready_pickup','shipped','delivered')`);
function productData() {
  const products = all(`SELECT p.id, p.name, p.visible, (SELECT url FROM images i WHERE i.product_id = p.id ORDER BY position, id LIMIT 1) AS image FROM products p`)
    .map((p) => ({ ...p, image: (p.image || '').replace(/-1024-1024\.webp$/, '-320-0.webp') }));
  const variants = all('SELECT product_id, color, size, price, promo_price, stock FROM variants');
  // Las ventas importadas de Tiendanube no traen el id de la prenda: se cruzan por nombre.
  // El talle y el color salen de la variante ("Negro · Talle M") o de lo que va entre paréntesis ("(Beige, M)").
  const match = productMatcher();
  const norm = (x) => String(x || '').trim().toLowerCase();
  const SIZES = new Set(variants.map((v) => norm(v.size)).filter(Boolean)), COLORS = new Set(variants.map((v) => norm(v.color)).filter(Boolean));
  const sales = soldItems().map((s) => {
    let size = '', color = '';
    const paren = (String(s.name || '').match(/\(([^)]*)\)\s*$/) || [])[1] || '';
    const parts = [...String(s.variant_label || '').split(/\s*·\s*/), ...paren.split(/\s*,\s*/)].filter(Boolean);
    for (const part of parts) {
      const t = part.replace(/^talle\s*/i, '');
      if (/^talle\s/i.test(part) || (SIZES.has(norm(t)) && !COLORS.has(norm(t)))) size ||= t;
      else if (!color && !/^\d+$/.test(t)) color = part;
    }
    return { ...s, product_id: s.product_id || match(s)?.id || null, size, color };
  });
  return productInsights(products, variants, sales);
}
const customerData = () => customerInsights(customerTable(
  all('SELECT id, email, name, phone, created_at, marketing_opt_out FROM customers'),
  all('SELECT email, name, phone, total, status, paid_at, created_at FROM orders'),
));
const timeData = () => timeInsights(all('SELECT total, status, paid_at, created_at FROM orders WHERE paid_at IS NOT NULL'));
admin.get('/insights/products', (req, res) => res.json(productData()));
admin.get('/insights/customers', (req, res) => res.json({ ...customerData(), time: timeData() }));
admin.get('/insights/ideas', (req, res) => {
  const cust = customerData(), prod = productData(), time = timeData();
  const carts = get("SELECT COUNT(*) AS active, COALESCE(SUM(subtotal),0) AS value FROM carts WHERE status = 'active'");
  const u = get("SELECT COUNT(*) AS of, SUM(CASE WHEN paid_at IS NULL THEN 1 ELSE 0 END) AS n FROM orders WHERE created_at >= datetime('now','-90 days') AND COALESCE(source,'') <> 'tiendanube'");
  const ideas = salesIdeas({ cust, prod, time, carts, tracking: getSetting('tracking'), freeShippingFrom: getSetting('shipping').freeShippingFrom || 0, unpaid: { n: u.n || 0, of: u.of || 0 } });
  res.json({ ideas, summary: { buyers: cust.totals.buyers, repeatRate: cust.totals.repeatRate, ltv: cust.totals.ltv, stockValue: prod.totals.stockValue, quietValue: prod.totals.quietValue, ticket: time.ticket } });
});
