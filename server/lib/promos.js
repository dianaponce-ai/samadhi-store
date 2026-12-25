// Promociones por email: el equipo las escribe en Panel → Promociones y salen de a tandas con las tareas
// automáticas, sin pasar el límite diario (así queda lugar para los avisos de pedidos).
import crypto from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { db, all, get, run, runBatch, getSetting, setSetting } from './db.js';
import { config } from './config.js';
import { HttpError, isEmail } from './util.js';
import { resendBatch, resendSend } from '../integrations/resend.js';
import { renderPromo } from './email-templates.js';
import { replyAddress, storeCtx, unsubscribeLink } from './mail.js';
import { customerTable, SEGMENTS } from './insights.js';
import { promoOf, todayAR } from './sale.js';
import './carts.js'; // crea las columnas de consentimiento y baja

db.exec(`
CREATE TABLE IF NOT EXISTS promos (
  id INTEGER PRIMARY KEY,
  subject TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  button TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  product_ids TEXT NOT NULL DEFAULT '[]',
  coupon_code TEXT NOT NULL DEFAULT '',
  segment TEXT NOT NULL DEFAULT '',
  include_unknown INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'borrador',
  last_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT,
  finished_at TEXT
);
CREATE TABLE IF NOT EXISTS promo_recipients (
  id INTEGER PRIMARY KEY,
  promo_id INTEGER NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pendiente',
  claim TEXT,
  claimed_at TEXT,
  sent_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS promo_recipients_uniq ON promo_recipients(promo_id, email);
CREATE INDEX IF NOT EXISTS promo_recipients_status ON promo_recipients(status);
`);

if (!db.prepare('PRAGMA table_info(promos)').all().some((c) => c.name === 'send_until')) db.exec("ALTER TABLE promos ADD COLUMN send_until TEXT NOT NULL DEFAULT ''");
for (const col of ['image_url', 'image_alt']) if (!db.prepare('PRAGMA table_info(promos)').all().some((c) => c.name === col)) db.exec(`ALTER TABLE promos ADD COLUMN ${col} TEXT NOT NULL DEFAULT ''`);

const BATCH = 50;
const PER_RUN = 100; // por vuelta de las tareas (cada 10 minutos)
export const DEFAULT_DAILY = 80; // el plan gratis de Resend permite 100 por día en total
const dailyLimit = () => Number(getSetting('promos').dailyLimit) || DEFAULT_DAILY;
const clean = (s, n) => String(s ?? '').trim().slice(0, n);
const mustGet = (id) => { const p = get('SELECT * FROM promos WHERE id = ?', id); if (!p) throw new HttpError(404, 'No encontramos esa promoción.'); return p; };

// Grupos sólo para promociones, además de los del CRM. Primero las que compraron hace menos, por si el límite no alcanza para todas.
const GROUPS = { ...SEGMENTS, una_sola: { label: 'Una sola compra en total', help: 'compraron una vez, sin importar cuándo; salen primero las más recientes' } };
/** Quiénes la reciben: aceptaron promociones y no se dieron de baja. Con include_unknown, también las que no tienen el dato. */
export function audience({ segment = '', include_unknown = 0 } = {}) {
  const people = all('SELECT id, email, name, phone, created_at, marketing_opt_out, marketing_consent FROM customers');
  const out = new Set(all('SELECT email FROM email_optouts').map((r) => r.email));
  const ok = new Set(people.filter((c) => !c.marketing_opt_out && !out.has(c.email) && isEmail(c.email)
    && (Number(c.marketing_consent) === 1 || (Number(include_unknown) && c.marketing_consent == null))).map((c) => c.email));
  if (!GROUPS[segment]) return people.filter((c) => ok.has(c.email)).map((c) => ({ email: c.email, name: c.name }));
  return customerTable(people, all('SELECT email, name, phone, total, status, paid_at, created_at FROM orders'))
    .filter((c) => (segment === 'una_sola' ? c.orders === 1 : c.segment === segment) && ok.has(c.email))
    .sort((a, b) => String(b.last_paid || '').localeCompare(String(a.last_paid || ''))).map((c) => ({ email: c.email, name: c.name }));
}

function fields(b = {}) {
  const link = clean(b.link, 500);
  if (link && !/^(https:\/\/|\/)/.test(link)) throw new HttpError(422, 'El enlace del botón tiene que empezar con https:// o con /.');
  const image = clean(b.image_url, 500);
  if (image && !/^(https:\/\/|\/)/.test(image)) throw new HttpError(422, 'El enlace de la imagen tiene que empezar con https:// o con /.');
  const until = String(b.send_until || '');
  if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new HttpError(422, 'Revisá la fecha de último día de envío.');
  return {
    send_until: until, image_url: image, image_alt: clean(b.image_alt, 200),
    subject: clean(b.subject, 160), title: clean(b.title, 160), body: clean(b.body, 5000), button: clean(b.button, 60), link,
    product_ids: JSON.stringify((Array.isArray(b.product_ids) ? b.product_ids : []).map(Number).filter(Boolean).slice(0, 8)),
    coupon_code: clean(b.coupon_code, 40), segment: GROUPS[b.segment] ? b.segment : '', include_unknown: b.include_unknown ? 1 : 0,
  };
}

const dayLabel = (d) => new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
/** Parte común del email (prendas y cupón): se calcula una sola vez por tanda. */
function content(p) {
  const coupon = p.coupon_code ? get('SELECT code, kind, value, ends_at FROM coupons WHERE code = ? AND active = 1 AND (ends_at IS NULL OR ends_at = \'\' OR ends_at >= date(\'now\', \'-3 hours\'))', p.coupon_code) : null;
  const q = coupon ? `?cupon=${encodeURIComponent(coupon.code)}` : '';
  const items = JSON.parse(p.product_ids || '[]').map((id) => {
    const x = get('SELECT id, name, slug FROM products WHERE id = ? AND visible = 1', id);
    if (!x) return null;
    const v = get('SELECT MIN(price) AS price, MIN(COALESCE(promo_price, price)) AS now FROM variants WHERE product_id = ? AND (stock IS NULL OR stock > 0)', id);
    if (!v?.price) return null; // agotada: no se ofrece
    return { name: x.name, price: v.price, promo: promoOf({ price: v.price, promo_price: v.now }), image: get('SELECT url FROM images WHERE product_id = ? ORDER BY position LIMIT 1', id)?.url || '', url: `/${q}#p/${x.slug}` };
  }).filter(Boolean);
  const url = p.link ? (p.link.startsWith('/') ? config.publicUrl + p.link : p.link) : `${config.publicUrl}/${q}`;
  return { items, url, coupon: coupon ? { code: coupon.code, kind: coupon.kind, value: coupon.value, ends_label: coupon.ends_at ? dayLabel(coupon.ends_at) : '' } : null };
}
function build(p, shared, { email, name }) {
  const unsubscribe = unsubscribeLink(email);
  const store = storeCtx();
  const r = renderPromo({ store, name, links: { shop: store.url, promo: shared.url, unsubscribe }, promo: { subject: p.subject, title: p.title, body: p.body, button: p.button, image: p.image_url, imageAlt: p.image_alt, items: shared.items, coupon: shared.coupon } });
  // Si no consta que aceptó promociones, la norma pide avisar "publicidad" en el encabezado.
  const subject = p.include_unknown ? `Publicidad · ${r.subject}` : r.subject;
  const replyTo = replyAddress();
  return { from: config.mail.from, to: [email], subject, html: r.html, ...(replyTo ? { reply_to: replyTo } : {}), headers: { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
}

export function preview(body) {
  const p = fields(body);
  const m = build(p, content(p), { email: 'lucia@ejemplo.com', name: 'Lucía Fernández' });
  return { subject: m.subject, html: m.html };
}
const requireText = (p) => { if (!p.subject || !p.title || !p.body) throw new HttpError(422, 'Completá el asunto, el título y el texto.'); };
const requireResend = () => { if (!config.mail.resendKey) throw new HttpError(409, 'Todavía falta conectar Resend (RESEND_API_KEY en Vercel).'); };

export async function sendTest(body, to) {
  const p = fields(body);
  requireText(p); requireResend();
  if (!isEmail(to)) throw new HttpError(422, 'Revisá el email de destino.');
  const m = build(p, content(p), { email: to, name: 'Lucía Fernández' });
  try { await resendSend({ apiKey: config.mail.resendKey, from: m.from, to, subject: `[Prueba] ${m.subject}`, html: m.html, replyTo: m.reply_to }); }
  catch (e) { console.error('[promos]', e.detail || e.message); throw new HttpError(502, e.message); }
  return { ok: true, to };
}

const counts = (id) => Object.fromEntries(all('SELECT status, COUNT(*) AS n FROM promo_recipients WHERE promo_id = ? GROUP BY status', id).map((r) => [r.status, Number(r.n)]));
const view = (p) => ({ ...p, product_ids: JSON.parse(p.product_ids || '[]'), counts: counts(p.id) });
export const campaign = (id) => view(mustGet(id));
const sentToday = () => Number(get("SELECT COUNT(*) AS n FROM promo_recipients WHERE status IN ('enviado', 'enviando') AND COALESCE(sent_at, claimed_at) >= datetime('now', 'start of day')").n);

export function overview() {
  const c = get(`SELECT COUNT(*) AS total, SUM(CASE WHEN marketing_consent = 1 THEN 1 ELSE 0 END) AS yes, SUM(CASE WHEN marketing_consent = 0 THEN 1 ELSE 0 END) AS no,
    SUM(CASE WHEN marketing_consent IS NULL THEN 1 ELSE 0 END) AS unknown FROM customers`);
  return {
    promos: all('SELECT * FROM promos ORDER BY id DESC LIMIT 50').map(view),
    segments: Object.entries(GROUPS).map(([key, s]) => ({ key, label: s.label, help: s.help })),
    products: all('SELECT id, name FROM products WHERE visible = 1 ORDER BY name'),
    coupons: all("SELECT code FROM coupons WHERE active = 1 AND (ends_at IS NULL OR ends_at = '' OR ends_at >= date('now', '-3 hours')) AND max_uses IS NULL ORDER BY id DESC LIMIT 50").map((x) => x.code),
    consent: { total: Number(c.total), yes: Number(c.yes) || 0, no: Number(c.no) || 0, unknown: Number(c.unknown) || 0 },
    resend: !!config.mail.resendKey, dailyLimit: dailyLimit(), sentToday: sentToday(),
  };
}
export function saveLimit(n) {
  const v = Math.min(50000, Math.max(1, Math.round(Number(n)) || DEFAULT_DAILY));
  setSetting('promos', { ...getSetting('promos'), dailyLimit: v });
  return { dailyLimit: v };
}

export function saveCampaign(id, body) {
  const f = fields(body), cols = Object.keys(f);
  if (id) {
    // Una vez que empezó a salir no se edita: todas reciben lo mismo.
    if (mustGet(id).status !== 'borrador') throw new HttpError(409, 'Esta promoción ya empezó a enviarse y no se puede editar.');
    run(`UPDATE promos SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...cols.map((k) => f[k]), id);
    return campaign(id);
  }
  const r = run(`INSERT INTO promos(${cols.join(', ')}) VALUES(${cols.map(() => '?').join(', ')})`, ...cols.map((k) => f[k]));
  return campaign(Number(r.lastInsertRowid));
}
export function deleteCampaign(id) {
  if (mustGet(id).status !== 'borrador') throw new HttpError(409, 'Sólo se pueden borrar los borradores.');
  run('DELETE FROM promos WHERE id = ?', id);
  return { ok: true };
}
export function pauseCampaign(id) {
  run("UPDATE promos SET status = 'pausada' WHERE id = ? AND status = 'enviando'", mustGet(id).id);
  return campaign(id);
}

const expired = (p) => !!p.send_until && todayAR() > p.send_until;
/** Empieza (o retoma) el envío. `expected` es la cantidad que la persona vio y confirmó. */
export async function startCampaign(id, expected) {
  const p = mustGet(id);
  requireText(p); requireResend();
  if (expired(p)) throw new HttpError(409, 'El último día de envío ya pasó.');
  if (p.status === 'borrador') {
    if (p.coupon_code && !content(p).coupon) throw new HttpError(409, 'El cupón de esta promoción ya no está activo.');
    const people = audience(p);
    if (!people.length) throw new HttpError(409, 'No hay clientas para esta promoción.');
    if (people.length !== expected) throw new HttpError(409, `La cantidad de destinatarias cambió: ahora son ${people.length}. Revisala y confirmá de nuevo.`);
    if (!run("UPDATE promos SET status = 'preparando' WHERE id = ? AND status = 'borrador'", id).changes) throw new HttpError(409, 'Esta promoción ya se está enviando.');
    try { runBatch(people.map((x) => ['INSERT OR IGNORE INTO promo_recipients(promo_id, email, name) VALUES(?,?,?)', id, x.email, x.name || ''])); }
    catch (e) { run("UPDATE promos SET status = 'borrador' WHERE id = ?", id); throw e; }
    run("UPDATE promos SET status = 'enviando', started_at = datetime('now'), last_error = '' WHERE id = ?", id);
  } else if (p.status === 'pausada') run("UPDATE promos SET status = 'enviando', last_error = '' WHERE id = ?", id);
  else throw new HttpError(409, 'Esta promoción ya se envió o se está enviando.');
  waitUntil(sendCampaigns().catch((e) => console.error('[promos]', e.message)));
  return campaign(id);
}

/** Reserva una tanda. La reserva es atómica: dos tareas a la vez nunca toman a la misma clienta. */
function claimBatch(promoId, n) {
  // Más de 23 horas a medias: Resend ya no recuerda la clave. No se repite, para no mandar dos veces.
  run("UPDATE promo_recipients SET status = 'incierto' WHERE promo_id = ? AND status = 'enviando' AND claimed_at <= datetime('now', '-23 hours')", promoId);
  // Primero, una tanda que quedó a medias: se repite igual (misma clave), así Resend no la manda dos veces.
  const stale = get("SELECT claim FROM promo_recipients WHERE promo_id = ? AND status = 'enviando' AND claimed_at < datetime('now', '-15 minutes') AND claimed_at > datetime('now', '-23 hours') ORDER BY id LIMIT 1", promoId);
  if (stale) return stale.claim;
  if (n < 1) return null;
  const claim = crypto.randomUUID();
  const r = run(`UPDATE promo_recipients SET status = 'enviando', claim = ?, claimed_at = datetime('now')
    WHERE status = 'pendiente' AND id IN (SELECT id FROM promo_recipients WHERE promo_id = ? AND status = 'pendiente' ORDER BY id LIMIT ?)`, claim, promoId, n);
  return r.changes ? claim : null;
}

const mark = (rows, status) => runBatch(rows.map((r) => ["UPDATE promo_recipients SET status = ?, sent_at = datetime('now') WHERE id = ?", status, r.id]));
/** Manda una tanda. Si Resend la rechaza por una dirección mala, la parte en dos hasta encontrarla. */
async function deliver(p, shared, rows, key) {
  try {
    await resendBatch({ apiKey: config.mail.resendKey, emails: rows.map((r) => build(p, shared, r)), idempotencyKey: key });
  } catch (e) {
    if (e.status !== 422 && e.status !== 400) throw e;
    if (rows.length === 1) { console.error('[promos]', e.message); mark(rows, 'error'); return 0; }
    const h = Math.ceil(rows.length / 2);
    return (await deliver(p, shared, rows.slice(0, h), key + 'a')) + (await deliver(p, shared, rows.slice(h), key + 'b'));
  }
  mark(rows, 'enviado');
  runBatch(rows.map((r) => ["INSERT INTO email_log(template, to_email, subject, status) VALUES('promo', ?, ?, 'enviado')", r.email, p.subject]));
  return rows.length;
}

/** Sigue con las promociones en curso. La llaman las tareas automáticas. */
export async function sendCampaigns() {
  if (!config.mail.resendKey) return 0;
  let sent = 0;
  for (const p of all("SELECT * FROM promos WHERE status = 'enviando' ORDER BY id")) {
    // Pasó el último día: las que faltaban no la reciben (un saludo o un descuento vencido no sirve).
    if (expired(p)) run("UPDATE promo_recipients SET status = 'vencida' WHERE promo_id = ? AND status = 'pendiente'", p.id);
    const shared = content(p);
    while (sent < PER_RUN && get('SELECT status FROM promos WHERE id = ?', p.id).status === 'enviando') {
      const claim = claimBatch(p.id, Math.min(BATCH, PER_RUN - sent, dailyLimit() - sentToday()));
      if (!claim) break;
      const taken = all("SELECT id, email, name FROM promo_recipients WHERE claim = ? AND status = 'enviando' ORDER BY id", claim);
      // Quien se dio de baja después de empezar ya no la recibe.
      const out = new Set([...all('SELECT email FROM email_optouts'), ...all('SELECT email FROM customers WHERE marketing_opt_out = 1')].map((r) => r.email));
      const gone = taken.filter((r) => out.has(r.email)), rows = taken.filter((r) => !out.has(r.email));
      if (gone.length) mark(gone, 'baja');
      if (!rows.length) continue;
      try {
        const n = await deliver(p, shared, rows, claim);
        sent += n;
        if (!n && rows.length > 1) {
          // Las rechazó a todas: el problema no son las direcciones. Se frena y vuelven a la cola.
          run("UPDATE promo_recipients SET status = 'pendiente', claim = NULL, claimed_at = NULL, sent_at = NULL WHERE claim = ? AND status = 'error'", claim);
          run("UPDATE promos SET status = 'pausada', last_error = 'Resend rechazó el envío. Revisá el dominio y el remitente.' WHERE id = ?", p.id);
          return sent;
        }
      } catch (e) {
        console.error('[promos]', e.status || '', e.message);
        const limit = e.status === 429;
        if (e.status === 409) {
          // Resend ya tenía esta tanda con otro contenido: lo más probable es que haya salido. No se repite.
          run("UPDATE promo_recipients SET status = 'incierto' WHERE claim = ? AND status = 'enviando'", claim);
          continue;
        }
        if (e.status && e.status < 500) {
          // Rechazo claro: no salió ninguna de las que siguen reservadas. Vuelven a la cola.
          run("UPDATE promo_recipients SET status = 'pendiente', claim = NULL, claimed_at = NULL WHERE claim = ? AND status = 'enviando'", claim);
          const msg = limit ? 'Resend llegó a su límite. Sigue sola más tarde.' : 'Resend rechazó el envío: revisá la clave y que el dominio esté verificado.';
          run('UPDATE promos SET last_error = ?, status = ? WHERE id = ?', msg, limit ? 'enviando' : 'pausada', p.id);
        } else run("UPDATE promos SET last_error = 'Resend no respondió. Se reintenta sola.' WHERE id = ?", p.id);
        return sent;
      }
    }
    if (!get("SELECT 1 AS x FROM promo_recipients WHERE promo_id = ? AND status IN ('pendiente', 'enviando') LIMIT 1", p.id))
      run("UPDATE promos SET status = 'enviada', finished_at = datetime('now'), last_error = '' WHERE id = ? AND status = 'enviando'", p.id);
    else if (sent) run("UPDATE promos SET last_error = '' WHERE id = ? AND status = 'enviando'", p.id);
  }
  return sent;
}
