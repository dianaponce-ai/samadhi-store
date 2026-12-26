// Embudo de compras: hasta dónde llegó cada visita y, si no pudo pagar, por qué. Es el mismo que tiene Casa Samadhi para las reservas.
// La tienda manda el paso con un código al azar del navegador (dura 24 h): sin nombre, email ni IP. Una fila por visita.
// Si la visita hace un pedido, el código queda en orders.visit: así se sabe si terminó pagando.
import { db, all, run } from './db.js';
import { HttpError } from './util.js';
import { todayAR } from './sale.js';

db.exec(`
CREATE TABLE IF NOT EXISTS visitas (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  canal TEXT NOT NULL,
  campania TEXT NOT NULL,
  paso INTEGER NOT NULL,
  orden INTEGER NOT NULL,
  motivo TEXT NOT NULL DEFAULT '',
  whatsapp INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS visitas_day ON visitas(day);
`);

const STEPS = [
  { n: 1, label: 'Entraron a la tienda', left: 'Se fueron sin abrir una prenda' },
  { n: 2, label: 'Miraron una prenda', left: 'No sumaron nada a la bolsa' },
  { n: 3, label: 'Sumaron a la bolsa', left: 'No iniciaron la compra' },
  { n: 4, label: 'Iniciaron la compra', left: 'No eligieron la entrega' },
  { n: 5, label: 'Eligieron la entrega', left: 'No tocaron el botón de pagar' },
  { n: 6, label: 'Tocaron el botón de pagar', left: 'El pedido no se completó' },
  { n: 7, label: 'Pasaron a pagar', left: 'No se acreditó el pago' },
];
const TRIED = 6;
const REASONS = {
  datos: 'Le faltó completar o corregir un dato', sin_stock: 'La prenda se agotó o quedaban menos', envio: 'No se pudo calcular el envío',
  cupon: 'El cupón no funcionó', sin_cobro: 'Mercado Pago no respondió o no estaba disponible', rechazado: 'Mercado Pago rechazó el pago',
  sin_pagar: 'Volvió de Mercado Pago sin pagar', error: 'Falló la web o la conexión',
};
const CHANNELS = ['Meta', 'Google', 'Otro'];
const KEEP_DAYS = 400;
const addDays = (k, n) => new Date(Date.parse(k + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

export const isVisitId = (v) => typeof v === 'string' && /^[a-z0-9]{12,32}$/.test(v);

/** Guarda lo que manda la tienda. `orden` numera los avisos de una visita, por si llegan cruzados. */
export function saveVisit(body) {
  const paso = Number(body?.paso), orden = Number(body?.orden);
  if (!isVisitId(body?.id) || !Number.isInteger(paso) || paso < 1 || paso > STEPS.length || !Number.isInteger(orden) || orden < 1 || orden > 1e6) throw new HttpError(422, 'Visita inválida.');
  const o = body.origen || {};
  run(`INSERT INTO visitas(id, day, canal, campania, paso, orden, motivo, whatsapp) VALUES(?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET paso = MAX(visitas.paso, excluded.paso), whatsapp = MAX(visitas.whatsapp, excluded.whatsapp),
      motivo = CASE WHEN excluded.orden >= visitas.orden THEN excluded.motivo ELSE visitas.motivo END, orden = MAX(visitas.orden, excluded.orden)`,
  body.id, todayAR(), CHANNELS.includes(o.canal) ? o.canal : 'Otro', typeof o.campania === 'string' ? o.campania.trim().slice(0, 120) : '',
  paso, orden, Object.hasOwn(REASONS, body.motivo) ? body.motivo : '', body.whatsapp === true ? 1 : 0);
}

export const pruneVisits = () => run('DELETE FROM visitas WHERE day < ?', addDays(todayAR(), -KEEP_DAYS));

const inReview = (o) => !!o.payment_id && ['pending', 'in_process', 'authorized'].includes(o.payment_status);
// Todavía puede pagarse: transferencia reservada o pago que Mercado Pago está revisando. No cuenta como "no pudo".
const waiting = (o) => o.status === 'pending_payment' && (o.payment_method === 'transferencia' || inReview(o));
function whyUnpaid(o) {
  if (o.payment_method === 'transferencia') return o.status === 'pending_payment' ? 'Falta la transferencia' : 'No hizo la transferencia';
  if (o.payment_status === 'rejected') return REASONS.rechazado;
  if (inReview(o)) return 'Mercado Pago está revisando el pago';
  if (!o.mp_preference_id) return REASONS.sin_cobro;
  return 'No terminó el pago en Mercado Pago';
}

/** Cuántas visitas llegaron a cada paso, dónde se quedaron y por qué no pudieron, por canal y campaña. */
export function funnelReport(q = {}) {
  const days = [7, 30, 90].includes(Number(q.days)) ? Number(q.days) : 30;
  const canal = CHANNELS.includes(q.canal) ? q.canal : '';
  const from = addDays(todayAR(), 1 - days);
  const rows = all('SELECT id, canal, campania, paso, motivo, whatsapp FROM visitas WHERE day >= ?', from).filter((v) => !canal || v.canal === canal);
  // El día empieza a las 3:00 UTC (hora argentina). source = '' deja afuera las ventas importadas de Tiendanube.
  const orders = all(`SELECT id, number, name, email, phone, total, status, payment_status, payment_id, payment_method, mp_preference_id, visit, created_at, paid_at,
      (SELECT COUNT(*) FROM payment_receipts r WHERE r.order_id = orders.id) AS receipts
    FROM orders WHERE source = '' AND created_at >= ? ORDER BY id DESC`, `${from} 03:00:00`);

  const byVisit = new Map();
  for (const o of orders) if (o.visit) byVisit.set(o.visit, [...(byVisit.get(o.visit) || []), o]);
  for (const v of rows) {
    const list = byVisit.get(v.id) || [];
    v.done = list.some((o) => o.paid_at);
    v.waiting = !v.done && list.some(waiting);
    // El rechazo lo avisa Mercado Pago: vale aunque la clienta no haya vuelto a la tienda.
    if (list[0]?.payment_status === 'rejected') v.motivo = 'rechazado';
  }
  const count = (list, fn) => list.reduce((a, v) => a + (fn(v) ? 1 : 0), 0);
  const open = rows.filter((v) => !v.done), lost = open.filter((v) => !v.waiting);

  const camps = new Map();
  for (const v of rows) { const k = JSON.stringify([v.canal, v.campania]); camps.set(k, [...(camps.get(k) || []), v]); }

  // Pedidos sin pagar: salen de los pedidos, así que cuentan también los de antes de medir los pasos. Uno por clienta (el último),
  // y no aparece quien después pagó otro pedido ni quien ya mandó el comprobante.
  const inChannel = new Set(rows.map((v) => v.id)), seen = new Set(), paidLater = new Set(), unpaid = [];
  for (const o of orders) { // del más nuevo al más viejo
    if (o.paid_at) { paidLater.add(o.email); continue; }
    if (!['pending_payment', 'cancelled'].includes(o.status) || o.receipts || paidLater.has(o.email) || seen.has(o.email) || (canal && !inChannel.has(o.visit))) continue;
    seen.add(o.email); unpaid.push(o);
  }
  const reached = (v, n) => v.paso >= n || v.done;
  return {
    days, canal, from, total: rows.length,
    steps: [...STEPS.map((s) => ({ label: s.label, n: count(rows, (v) => reached(v, s.n)), left: s.left, stayed: count(lost, (v) => v.paso === s.n), waiting: count(open, (v) => v.waiting && v.paso === s.n) })),
      { label: 'Compra pagada', n: count(rows, (v) => v.done), left: '', stayed: 0, waiting: 0 }],
    wanted: count(lost, (v) => v.paso >= TRIED), waiting: count(open, (v) => v.waiting), blocked: count(lost, (v) => v.motivo), whatsapp: count(open, (v) => v.whatsapp),
    reasons: Object.entries(REASONS).map(([key, label]) => ({ key, label, n: count(lost, (v) => v.motivo === key) })).filter((x) => x.n).sort((a, b) => b.n - a.n),
    campaigns: [...camps].map(([k, l]) => { const [c, name] = JSON.parse(k); return { canal: c, name, visits: l.length, bag: count(l, (v) => reached(v, 3)), checkout: count(l, (v) => reached(v, 4)), tried: count(l, (v) => reached(v, TRIED)), blocked: count(l, (v) => v.motivo && !v.done && !v.waiting), paid: count(l, (v) => v.done) }; }).sort((a, b) => b.visits - a.visits).slice(0, 30),
    unpaid: { total: unpaid.length, amount: unpaid.reduce((a, o) => a + o.total, 0), list: unpaid.slice(0, 30).map((o) => ({ id: o.id, number: o.number, name: o.name, phone: o.phone, total: o.total, status: o.status, why: whyUnpaid(o), created_at: o.created_at })) },
  };
}
