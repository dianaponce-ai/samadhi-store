// Claves de Mercado Pago: se cargan en el panel (Pagos) o, si no, en las variables del servidor.
// Las del panel se guardan cifradas en la base y nunca vuelven al navegador.
import crypto from 'node:crypto';
import { config } from './config.js';
import { getSetting, setSetting, pgUrl, tursoUrl } from './db.js';

const KEY = '_mp_keys'; // con guion bajo: no sale en /settings ni en la vista previa

// La clave de cifrado sale de datos que están en el servidor y no en la base. Una copia de la base sola no alcanza para leerlas.
// Se prueban todas al leer, así agregar SESSION_SECRET más adelante no obliga a cargar las claves de nuevo.
const secrets = () => [process.env.SESSION_SECRET?.trim(), pgUrl, tursoUrl, config.sessionSecret].filter(Boolean);
const derive = (secret) => Buffer.from(crypto.hkdfSync('sha256', secret, 'samadhi', 'claves-mercado-pago', 32));

export function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', derive(secrets()[0]), iv);
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}
export function decrypt(value) {
  if (!value) return '';
  const [iv, tag, data] = value.split('.').map((p) => Buffer.from(p, 'base64url'));
  for (const s of secrets()) {
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', derive(s), iv);
      d.setAuthTag(tag);
      return Buffer.concat([d.update(data), d.final()]).toString('utf8');
    } catch { /* se cifró con otra: probamos la siguiente */ }
  }
  console.error('[claves] Hay una clave guardada en el panel que no se puede leer: hay que cargarla de nuevo.');
  return '';
}

// Se leen en cada uso: otra instancia de Vercel puede haber guardado una clave nueva.
export const mpKeys = {
  get accessToken() { return decrypt(getSetting(KEY).accessToken) || config.mp.accessToken; },
  get webhookSecret() { return decrypt(getSetting(KEY).webhookSecret) || config.mp.webhookSecret; },
  /** Sin Access Token la tienda usa el pago simulado. */
  get mock() { return !this.accessToken; },
  /** En la tienda publicada nunca se ofrece el pago simulado: sin Access Token, Mercado Pago no está disponible. */
  get available() { return process.env.VERCEL_ENV !== 'production' || !this.mock; },
};

/** Lo que ve el panel: si están cargadas y los últimos 4 caracteres. */
export function mpKeysStatus() {
  const s = getSetting(KEY);
  const one = (name) => {
    const saved = decrypt(s[name]);
    const value = saved || config.mp[name];
    return { set: !!value, last4: value ? value.slice(-4) : '', from: saved ? 'panel' : value ? 'servidor' : '', unreadable: !!s[name] && !saved };
  };
  return { accessToken: one('accessToken'), webhookSecret: one('webhookSecret'), account: decrypt(s.accessToken) ? s.account || '' : '', savedAt: s.savedAt || '', savedBy: s.savedBy || '' };
}

export function saveMpKeys({ accessToken, webhookSecret, account }, by) {
  const s = getSetting(KEY);
  if (accessToken) Object.assign(s, { accessToken: encrypt(accessToken), account: account || '' });
  if (webhookSecret) s.webhookSecret = encrypt(webhookSecret);
  setSetting(KEY, { ...s, savedAt: new Date().toISOString(), savedBy: by });
}

export function clearMpKeys() { setSetting(KEY, {}); }
