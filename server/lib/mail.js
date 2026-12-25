// Envío de los emails automáticos. Las plantillas viven en email-templates.js.
// Cada envío queda en email_log (también cuando falta SMTP, para poder revisarlo desde el panel).
import crypto from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { config } from './config.js';
import { resendSend } from '../integrations/resend.js';
import { db, all, get, run, getSetting } from './db.js';
import { TEMPLATES, render } from './email-templates.js';

db.exec(`
CREATE TABLE IF NOT EXISTS email_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  template TEXT NOT NULL,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL,
  order_id INTEGER,
  html TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS email_log_at ON email_log(at);
CREATE TABLE IF NOT EXISTS email_optouts (
  email TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

/** Baja de recordatorios y promociones. Vale también para quien dejó su email sin tener cuenta ni compras. */
export function optOut(email) {
  const to = String(email).toLowerCase().trim();
  run('INSERT OR IGNORE INTO email_optouts(email) VALUES(?)', to);
  run('UPDATE customers SET marketing_opt_out = 1 WHERE email = ?', to);
}
export const isOptedOut = (email) => {
  const to = String(email).toLowerCase().trim();
  return !!get('SELECT 1 AS x FROM email_optouts WHERE email = ?', to) || !!get('SELECT marketing_opt_out FROM customers WHERE email = ?', to)?.marketing_opt_out;
};

/** Guarda lo que eligió en la casilla de promociones. La casilla viene tildada, así que un "sí" nunca pisa un "no" ni una baja anteriores. */
export function savePromoChoice(customerId, choice) {
  if (choice === false) run('UPDATE customers SET marketing_consent = 0 WHERE id = ?', customerId);
  else if (choice === true) run(`UPDATE customers SET marketing_consent = 1 WHERE id = ? AND marketing_consent IS NULL AND marketing_opt_out = 0
    AND email NOT IN (SELECT email FROM email_optouts)`, customerId);
}

export const EMAIL_DEFAULTS = {
  enabled: Object.fromEntries(Object.keys(TEMPLATES).map((k) => [k, true])),
  paymentReminderHours: 24,
  transferReminderHoursBefore: 12,
  pickupReminderDays: 3,
  cartReminder1Hours: 1,
  cartReminder2Hours: 48,
  staffEmails: '',
  custom: {}, // textos editados en el panel, por email
};
export function emailSettings() {
  const s = getSetting('emails');
  return { ...EMAIL_DEFAULTS, ...s, enabled: { ...EMAIL_DEFAULTS.enabled, ...(s.enabled || {}) }, custom: s.custom || {} };
}

let transport = null;
async function getTransport() {
  if (!config.mail.smtpUrl) return null;
  if (!transport) {
    const nodemailer = (await import('nodemailer')).default;
    transport = nodemailer.createTransport(config.mail.smtpUrl);
  }
  return transport;
}

export function storeCtx() {
  const s = getSetting('store');
  return { name: s.name, url: config.publicUrl, whatsapp: s.whatsapp, instagram: s.instagram };
}

/** Firma para el link de baja de recordatorios (no hace falta guardar nada). */
export const unsubscribeToken = (email) => crypto.createHmac('sha256', config.sessionSecret).update('baja:' + String(email).toLowerCase()).digest('base64url').slice(0, 24);
export const unsubscribeLink = (email) => `${config.publicUrl}/api/email/baja?e=${encodeURIComponent(email)}&t=${unsubscribeToken(email)}`;

/** En Vercel la función puede frenarse apenas responde: waitUntil la mantiene viva hasta que el envío termina.
 * Fuera de Vercel no hace nada. Devuelve la misma promesa, así quien quiera puede esperarla. */
function keepAlive(promise) {
  waitUntil(promise.catch(() => {}));
  return promise;
}

/** Envía una plantilla. Devuelve el estado que quedó en el historial. */
export function sendTemplate(key, to, ctx, opts) {
  return keepAlive(deliver(key, to, ctx, opts));
}
async function deliver(key, to, ctx, { orderId = null, force = false } = {}) {
  const tpl = TEMPLATES[key];
  if (!tpl || !to) return 'omitido';
  const settings = emailSettings();
  if (!force && !settings.enabled[key]) return 'desactivado';
  if (tpl.marketing && !force) {
    if (isOptedOut(to)) return 'dado de baja';
  }
  const c = { store: storeCtx(), links: {}, ...ctx };
  c.links = { shop: c.store.url, panel: `${c.store.url}/admin/`, unsubscribe: unsubscribeLink(to), ...ctx.links };
  const { subject, html } = render(key, c, settings.custom[key]);
  const replyTo = tpl.group === 'equipo' ? null : replyAddress();
  let status = 'enviado';
  const t = await getTransport();
  if (config.mail.resendKey) {
    try { await resendSend({ apiKey: config.mail.resendKey, from: config.mail.from, to, subject, html, replyTo }); }
    catch (err) { status = 'error: ' + err.message.slice(0, 120); console.error('[mail]', err.detail || err.message); }
  } else if (!t) status = 'sin enviar (falta SMTP o RESEND_API_KEY)';
  else {
    try { await t.sendMail({ from: config.mail.from, to, subject, html, ...(replyTo ? { replyTo } : {}) }); }
    catch (err) { status = 'error: ' + err.message.slice(0, 120); console.error('[mail]', err.message); }
  }
  run('INSERT INTO email_log(template, to_email, subject, status, order_id, html) VALUES(?,?,?,?,?,?)', key, to, subject, status, orderId, html);
  if (status !== 'enviado') console.log(`[mail] ${key} → ${to}: ${status}`);
  return status;
}

export function staffRecipients() {
  const s = emailSettings();
  return [...new Set([...(s.staffEmails || '').split(/[,;\s]+/), config.mail.storeNotify].filter((x) => x && x.includes('@')))];
}

/** A dónde llegan las respuestas de las clientas: la primera casilla del equipo (el dominio no recibe emails). */
export const replyAddress = () => staffRecipients()[0] || null;

const METHOD = { correo_domicilio: 'Correo Argentino a domicilio', correo_sucursal: 'Correo Argentino a sucursal', andreani_domicilio: 'Correo Argentino a domicilio', andreani_sucursal: 'Correo Argentino a sucursal', retiro: 'Retiro en el local' };
export function orderCtx(order) {
  const items = all('SELECT name, variant_label, image, unit_price, qty FROM order_items WHERE order_id = ?', order.id)
    .map((i) => ({ ...i, image: (i.image || '').replace(/-1024-1024\.webp$/, '-320-0.webp') }));
  return {
    name: order.name,
    order: {
      number: order.number, subtotal: order.subtotal, discount: order.discount, shippingCost: order.shipping_cost, total: order.total,
      shippingMethod: order.shipping_method, shippingLabel: METHOD[order.shipping_method], items, customerName: order.name, email: order.email, phone: order.phone,
      paymentMethod: order.payment_method === 'transferencia' ? 'transferencia' : 'mercadopago',
    },
    links: { account: `${config.publicUrl}/?cuenta=1`, order: `${config.publicUrl}/pedido.html?t=${order.token}`, panel: `${config.publicUrl}/admin/#pedido/${order.id}` },
  };
}

/** Email a la clienta sobre su pedido. */
export function notifyOrder(key, order, extra = {}) {
  const ctx = orderCtx(order);
  return sendTemplate(key, order.email, { ...ctx, ...extra, links: { ...ctx.links, ...(extra.links || {}) } }, { orderId: order.id }).catch((e) => console.error('[mail]', e.message));
}
/** Aviso al equipo. */
export function notifyStaff(key, ctx, orderId = null) {
  return keepAlive((async () => {
    for (const to of staffRecipients()) await sendTemplate(key, to, ctx, { orderId }).catch(() => {});
  })());
}

export function recentLog(limit = 80) {
  return all('SELECT id, at, template, to_email, subject, status, order_id FROM email_log ORDER BY id DESC LIMIT ?', limit);
}
