// Cuentas de las clientas. Cada clienta de la base (compró en la tienda, vino de Tiendanube o se registró) tiene su
// cuenta: hasta que elige una clave está "sin activar". Sus compras viejas y su foto son datos privados, así que
// sólo se ven después de comprobar que el email es suyo, con un link que se le manda a esa casilla.
import sharp from 'sharp';
import { config } from './config.js';
import { db, all, get, run } from './db.js';
import { HttpError, randomToken } from './util.js';
import { hashPassword } from './auth.js';
import { sendTemplate } from './mail.js';

db.exec(`
CREATE TABLE IF NOT EXISTS password_resets (
  token TEXT PRIMARY KEY, kind TEXT NOT NULL, user_id INTEGER NOT NULL,
  expires_at TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS customer_photos (
  customer_id INTEGER PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  data BLOB NOT NULL
);
`);
if (!all('PRAGMA table_info(password_resets)').some((c) => c.name === 'created_at')) db.exec('ALTER TABLE password_resets ADD COLUMN created_at TEXT');

// ── Links por email ──────────────────────────────────────
// kind: 'staff' (clave del equipo), 'customer' (clave de una clienta) o 'confirm' (confirmar el email de una cuenta).
export function issueToken(kind, userId, hours) {
  const token = randomToken(24);
  run(`INSERT INTO password_resets(token, kind, user_id, expires_at, created_at) VALUES(?,?,?, datetime('now', ?), datetime('now'))`, token, kind, userId, `+${hours} hours`);
  return token;
}
/** Para que nadie llene la casilla de otra persona ni gaste el cupo diario de emails. */
function tooMany(kind, userId) {
  const n = (since) => get('SELECT COUNT(*) AS n FROM password_resets WHERE kind = ? AND user_id = ? AND created_at > datetime(\'now\', ?)', kind, userId, since).n;
  return n('-2 minutes') > 0 || n('-1 day') >= 5;
}
// El equipo elige su clave en el panel; las clientas, en la tienda.
const resetLink = (kind, token) => `${config.publicUrl}/${kind === 'staff' ? 'admin/' : ''}?reset=${token}`;

/** Manda el link para elegir la clave (o activar la cuenta, si todavía no tiene). Devuelve el estado del envío, o null si ya se mandaron varios. */
export async function sendAccessLink(kind, user, { hours = 1, limit = true } = {}) {
  if (limit && tooMany(kind, user.id)) return null;
  const links = { reset: resetLink(kind, issueToken(kind, user.id, hours)) };
  const activate = kind === 'customer' && !user.password_hash;
  return sendTemplate(activate ? 'account_activate' : 'password_reset', user.email, { name: user.name, links, linkHours: hours }, { force: true });
}
export const confirmLink = (customerId) => `${config.publicUrl}/?confirmar=${issueToken('confirm', customerId, 24 * 7)}`;
export async function sendConfirmLink(c) {
  if (tooMany('confirm', c.id)) return null;
  return sendTemplate('account_confirm', c.email, { name: c.name, links: { confirm: confirmLink(c.id) } }, { force: true });
}

export const validToken = (token) => get(`SELECT * FROM password_resets WHERE token = ? AND used = 0 AND expires_at > datetime('now')`, String(token || ''));

/** Clave nueva: vence los links pendientes. Las sesiones abiertas se cierran solas (ver sessionStamp en auth.js). */
export function setCustomerPassword(id, password) {
  const hash = hashPassword(password);
  run("UPDATE customers SET password_hash = ?, email_verified_at = COALESCE(email_verified_at, datetime('now')) WHERE id = ?", hash, id);
  run("UPDATE password_resets SET used = 1 WHERE user_id = ? AND kind IN ('customer', 'confirm')", id);
}
export function setStaffPassword(id, password) {
  run('UPDATE admin_users SET password_hash = ? WHERE id = ?', hashPassword(password), id);
  run("UPDATE password_resets SET used = 1 WHERE user_id = ? AND kind = 'staff'", id);
}
export function markVerified(id) {
  run("UPDATE customers SET email_verified_at = COALESCE(email_verified_at, datetime('now')) WHERE id = ?", id);
  run("UPDATE password_resets SET used = 1 WHERE user_id = ? AND kind = 'confirm'", id);
}

// ── Cumpleaños ───────────────────────────────────────────
// Sólo día y mes ("MM-DD"): alcanza para saludarla y no hace falta pedirle la edad.
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export function parseBirthday(day, month) {
  if (!String(day ?? '').trim() && !String(month ?? '').trim()) return null;
  const d = Number(day), m = Number(month);
  if (!Number.isInteger(m) || m < 1 || m > 12 || !Number.isInteger(d) || d < 1 || d > DAYS[m - 1]) throw new HttpError(422, 'Revisá el día y el mes de tu cumpleaños.', { errors: { birthday: 'Elegí el día y el mes.' } });
  return `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// ── Foto ─────────────────────────────────────────────────
// Vive en su propia tabla: nunca pasa por /uploads (que es público) y sólo la ve la clienta con su sesión.
export const PHOTO_LIMIT = '4mb'; // Vercel corta los pedidos de más de 4,5 MB
export const photoAt = (customerId) => get('SELECT at FROM customer_photos WHERE customer_id = ?', customerId)?.at || null;
export function readPhoto(customerId) {
  const r = get('SELECT at, data FROM customer_photos WHERE customer_id = ?', customerId);
  return r ? { at: r.at, photo: `data:image/jpeg;base64,${Buffer.from(r.data).toString('base64')}` } : null;
}
export async function savePhoto(customerId, dataUrl) {
  const m = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  let buf = null;
  // Se vuelve a generar la imagen: así se comprueba que sea una foto y se le saca la ubicación y otros datos ocultos.
  if (m) buf = await sharp(Buffer.from(m[1], 'base64'), { limitInputPixels: 40e6 }).rotate().resize({ width: 1024, height: 1296, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer().catch(() => null);
  if (!buf) throw new HttpError(422, 'No pudimos leer esa foto. Probá con otra (JPG o PNG).');
  const at = new Date().toISOString();
  run('INSERT INTO customer_photos(customer_id, at, data) VALUES(?,?,?) ON CONFLICT(customer_id) DO UPDATE SET at = excluded.at, data = excluded.data', customerId, at, buf);
  return at;
}
export const deletePhoto = (customerId) => run('DELETE FROM customer_photos WHERE customer_id = ?', customerId);
