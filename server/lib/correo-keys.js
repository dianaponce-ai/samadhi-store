// Claves de MiCorreo (Correo Argentino): se cargan en el panel (Envíos) y se guardan cifradas, igual que las de Mercado Pago.
import { encrypt, decrypt } from './mp-keys.js';
import { getSetting, setSetting } from './db.js';

const KEY = '_correo_keys'; // con guion bajo: no sale en /settings ni en la vista previa

export const correoKeys = {
  get all() { const s = getSetting(KEY); return { apiUser: s.apiUser || '', apiPassword: decrypt(s.apiPassword), customerId: s.customerId || '' }; },
  /** Sin claves, la tienda cotiza con la lista de precios (lib/correo-tarifas.js). */
  get connected() { const k = this.all; return !!(k.apiUser && k.apiPassword && k.customerId); },
};
export function correoKeysStatus() {
  const s = getSetting(KEY);
  return { connected: correoKeys.connected, unreadable: !!s.apiPassword && !decrypt(s.apiPassword), apiUser: s.apiUser || '', customerId: s.customerId || '', savedAt: s.savedAt || '', savedBy: s.savedBy || '' };
}
export const saveCorreoKeys = ({ apiUser, apiPassword, customerId }, by) =>
  setSetting(KEY, { apiUser, apiPassword: encrypt(apiPassword), customerId, savedAt: new Date().toISOString(), savedBy: by });
export const clearCorreoKeys = () => setSetting(KEY, {});
