// Claves de Mercado Pago: se cargan en el panel (Pagos) o, si no, en las variables del servidor.
// Las del panel se guardan cifradas en la base y nunca vuelven al navegador.
import { config } from './config.js';
import { decryptWith, encryptWith } from './cifrado.js';
import { getSetting, setSetting, pgUrl, tursoUrl } from './db.js';

const KEY = '_mp_keys'; // con guion bajo: no sale en /settings ni en la vista previa

// La clave de cifrado sale de datos que están en el servidor y no en la base. Una copia de la base sola no alcanza para leerlas.
// Se prueban todas al leer, así agregar SESSION_SECRET más adelante no obliga a cargar las claves de nuevo.
const secrets = () => [process.env.SESSION_SECRET?.trim(), pgUrl, tursoUrl, config.sessionSecret].filter(Boolean);

export function encrypt(text) { return encryptWith(secrets()[0], text); }
export function decrypt(value) {
  if (!value) return '';
  const text = decryptWith(secrets(), value);
  if (text !== null) return text;
  console.error('[claves] Hay una clave guardada en el panel que no se puede leer: hay que cargarla de nuevo.');
  return '';
}

// La tienda publicada: producción en Vercel, o un servidor propio (Hostinger) con NODE_ENV=production.
const published = () => process.env.VERCEL ? process.env.VERCEL_ENV === 'production' : config.production || process.env.VERCEL_ENV === 'production';

// Se leen en cada uso: otra instancia de Vercel puede haber guardado una clave nueva.
export const mpKeys = {
  get accessToken() { return decrypt(getSetting(KEY).accessToken) || config.mp.accessToken; },
  get webhookSecret() { return decrypt(getSetting(KEY).webhookSecret) || config.mp.webhookSecret; },
  /** Sin Access Token la tienda usa el pago simulado. */
  get mock() { return !this.accessToken; },
  /** En la tienda publicada nunca se ofrece el pago simulado: sin Access Token, Mercado Pago no está disponible. */
  get available() { return !published() || !this.mock; },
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
