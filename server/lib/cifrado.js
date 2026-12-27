// Cifrado de las claves guardadas en la base (Mercado Pago y MiCorreo). No abre la base: también lo usa la mudanza.
import crypto from 'node:crypto';

const derive = (secret) => Buffer.from(crypto.hkdfSync('sha256', secret, 'samadhi', 'claves-mercado-pago', 32));

export function encryptWith(secret, text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', derive(secret), iv);
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}

/** Prueba cada secreto; null si ninguno la abre. */
export function decryptWith(secrets, value) {
  const [iv, tag, data] = value.split('.').map((p) => Buffer.from(p, 'base64url'));
  for (const s of secrets) {
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', derive(s), iv);
      d.setAuthTag(tag);
      return Buffer.concat([d.update(data), d.final()]).toString('utf8');
    } catch { /* se cifró con otra: probamos la siguiente */ }
  }
  return null;
}
