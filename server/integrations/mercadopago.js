// Mercado Pago · Checkout Pro
// Docs: https://www.mercadopago.com.ar/developers/es/docs/checkout-pro
import crypto from 'node:crypto';
import { config } from '../lib/config.js';
import { mpKeys } from '../lib/mp-keys.js';
import { HttpError } from '../lib/util.js';

const API = 'https://api.mercadopago.com';

async function mp(method, path, body, idempotencyKey) {
  const res = await fetch(API + path, {
    method,
    headers: {
      Authorization: `Bearer ${mpKeys.accessToken}`,
      'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) {
    const msg = data?.message || data?.error || `HTTP ${res.status}`;
    throw new Error(`Mercado Pago respondió con un error: ${msg}`);
  }
  return data;
}

/** Bancos de Visa y Mastercard que hoy ofrecen `n` cuotas sin interés en esta cuenta (sólo consulta, no cobra nada). */
export async function interestFreeCheck(n, amount = 100000) {
  const cards = [];
  for (const card of ['visa', 'master']) {
    const rows = await mp('GET', `/v1/payment_methods/installments?amount=${amount}&payment_method_id=${card}`);
    const seen = (Array.isArray(rows) ? rows : []).map((r) => ({ issuer: r.issuer?.name || card, cost: (r.payer_costs || []).find((c) => c.installments === n) })).filter((r) => r.cost);
    cards.push({ card, issuers: seen.length, free: seen.filter((r) => Number(r.cost.installment_rate) === 0).map((r) => r.issuer), total: Math.max(0, ...seen.map((r) => Number(r.cost.total_amount) || 0)) });
  }
  return { installments: n, amount, cards };
}

/**
 * Crea la preferencia de pago y devuelve el link para pagar.
 * En modo prueba (sin MP_ACCESS_TOKEN) devuelve un link a la página de pago simulado.
 */
export async function createPreference(order, items, payments = {}) {
  const back = `${config.publicUrl}/pedido.html?t=${encodeURIComponent(order.token)}`;
  if (mpKeys.mock) {
    return { id: `mock-${order.number}`, init_point: `${config.publicUrl}/pago-simulado.html?t=${encodeURIComponent(order.token)}`, mock: true };
  }
  // Mercado Pago no acepta ítems con precio negativo: si hay descuento, se envía el pedido como un solo ítem.
  const mpItems = order.discount > 0
    ? [{
        id: order.number,
        title: `Pedido ${order.number} · Samadhi Style`,
        description: items.map((i) => `${i.qty}× ${i.name}`).join(', ').slice(0, 250),
        quantity: 1,
        unit_price: order.subtotal - order.discount,
        currency_id: 'ARS',
      }]
    : items.map((i) => ({
        id: String(i.variant_id ?? i.sku ?? i.name),
        title: `${i.name}${i.variant_label ? ' · ' + i.variant_label : ''}`.slice(0, 250),
        picture_url: i.image || undefined,
        quantity: i.qty,
        unit_price: i.unit_price,
        currency_id: 'ARS',
      }));

  // El envío va como un ítem más: en `shipments` Mercado Pago lo trata aparte y no entra en el monto del pago.
  if (order.shipping_cost > 0) mpItems.push({ id: 'envio', title: 'Envío', quantity: 1, unit_price: order.shipping_cost, currency_id: 'ARS' });

  const [first, ...rest] = order.name.trim().split(/\s+/);
  const body = {
    items: mpItems,
    payer: { email: order.email, name: first, surname: rest.join(' ') || undefined },
    external_reference: order.number,
    back_urls: { success: back, failure: back, pending: back },
    auto_return: 'approved',
    notification_url: `${config.publicUrl}/api/webhooks/mercadopago`,
    statement_descriptor: 'SAMADHI STYLE',
    metadata: { order_number: order.number },
    // Tope de cuotas. Que sean sin interés se configura en tu cuenta de Mercado Pago (Promociones / Cuotas sin interés).
    payment_methods: payments.installments ? { installments: Number(payments.installments) } : undefined,
    expires: true,
    expiration_date_to: new Date(Date.now() + 48 * 3600e3).toISOString(),
  };
  const pref = await mp('POST', '/checkout/preferences', body, `pref-${order.number}-${order.total}`);
  return { id: pref.id, init_point: pref.init_point };
}

/** Pregunta a Mercado Pago de quién es un Access Token, antes de guardarlo. */
export async function checkAccessToken(token) {
  let res, data;
  try {
    res = await fetch(`${API}/users/me`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
    data = await res.json();
  } catch { throw new HttpError(502, 'No pudimos comprobar el Access Token con Mercado Pago. No se guardó: probá de nuevo en un momento.'); }
  if ([400, 401, 403].includes(res.status)) throw new HttpError(422, 'Mercado Pago no reconoce ese Access Token. Copialo de nuevo desde Tus integraciones → Credenciales → Producción.');
  if (!res.ok || !data?.id) throw new HttpError(502, 'No pudimos comprobar el Access Token con Mercado Pago. No se guardó: probá de nuevo en un momento.');
  if (data.tags?.includes('test_user') || token.startsWith('TEST-')) throw new HttpError(422, 'Ese Access Token es de prueba y no cobra de verdad. Copiá el de Producción.');
  if (data.site_id && data.site_id !== 'MLA') throw new HttpError(422, 'Ese Access Token es de una cuenta de Mercado Pago de otro país.');
  return { account: String(data.nickname || data.email || data.id) };
}

export async function getPayment(id) {
  return mp('GET', `/v1/payments/${encodeURIComponent(id)}`);
}

export async function refundPayment(id, amount) {
  return mp('POST', `/v1/payments/${encodeURIComponent(id)}/refunds`, amount ? { amount } : {}, `refund-${id}-${amount || 'total'}-${Date.now()}`);
}

/**
 * Valida la firma x-signature de una notificación.
 * Manifest: "id:{data.id};request-id:{x-request-id};ts:{ts};" (se omiten los pares que faltan),
 * HMAC-SHA256 con la clave secreta del webhook. El data.id alfanumérico va en minúsculas.
 */
export function verifySignature({ signature, requestId, dataId, secret = mpKeys.webhookSecret, toleranceSec = 600 }) {
  if (!secret) return { ok: true, skipped: true };
  if (!signature) return { ok: false, reason: 'falta x-signature' };
  const parts = Object.fromEntries(String(signature).split(',').map((p) => p.split('=').map((s) => s.trim())).filter((p) => p.length === 2).map(([k, v]) => [k.toLowerCase(), v]));
  const ts = parts.ts, v1 = parts.v1;
  if (!ts || !/^\d+$/.test(ts) || !v1) return { ok: false, reason: 'x-signature mal formado' };
  const segs = [];
  if (dataId) segs.push(`id:${/^[a-z0-9]+$/i.test(dataId) ? String(dataId).toLowerCase() : dataId}`);
  if (requestId) segs.push(`request-id:${requestId}`);
  segs.push(`ts:${ts}`);
  const manifest = segs.join(';') + ';';
  const expected = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(v1);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, reason: 'firma inválida' };
  const tsMs = ts.length > 10 ? Number(ts) : Number(ts) * 1000;
  if (toleranceSec && Math.abs(Date.now() - tsMs) > toleranceSec * 1000) return { ok: false, reason: 'notificación vencida' };
  return { ok: true };
}

export const PAYMENT_STATUS_ES = {
  approved: 'Aprobado',
  authorized: 'Autorizado',
  in_process: 'En revisión',
  in_mediation: 'En mediación',
  pending: 'Pendiente',
  rejected: 'Rechazado',
  cancelled: 'Cancelado',
  refunded: 'Devuelto',
  charged_back: 'Contracargo',
};
