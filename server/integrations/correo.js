// Correo Argentino · API MiCorreo (api.correoargentino.com.ar/micorreo/v1)
// POST /token (Basic) → Bearer · POST /users/validate → customerId · POST /rates · GET /agencies · POST /shipping/import
// La API no entrega el rótulo oficial ni el número de seguimiento: salen de la web de MiCorreo después de pagar el envío.
import { correoKeys } from '../lib/correo-keys.js';
import { getSetting } from '../lib/db.js';
import { paquete, tarifa, provinciaDe } from '../lib/correo-tarifas.js';

const BASE = 'https://api.correoargentino.com.ar/micorreo/v1';
export const MICORREO_WEB = 'https://www.correoargentino.com.ar/MiCorreo/public/';
export const SEGUIMIENTO_WEB = 'https://www.correoargentino.com.ar/formularios/e-commerce';
const PLAZO = '2 a 5 días hábiles';

let token = null; // { value, until, user }

async function login({ apiUser, apiPassword }, timeout) {
  const res = await fetch(`${BASE}/token`, {
    method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${apiUser}:${apiPassword}`).toString('base64')}` }, signal: AbortSignal.timeout(timeout),
  });
  if (res.status === 401 || res.status === 403) throw new Error('Correo Argentino rechazó el usuario o la contraseña de la API.');
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.token) throw new Error(`Correo Argentino no dio acceso (HTTP ${res.status}).`);
  return data.token;
}

async function call(method, path, { body, keys = correoKeys.all, timeout = 15000 } = {}) {
  const id = `${keys.apiUser}:${keys.apiPassword}`;
  for (let intento = 0; ; intento++) {
    // El token dura unas horas; se renueva a los 30 minutos o si lo rechaza.
    if (!token || token.id !== id || Date.now() > token.until) token = { id, value: await login(keys, timeout), until: Date.now() + 30 * 60e3 };
    const res = await fetch(BASE + path, {
      method, headers: { Authorization: `Bearer ${token.value}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeout),
    });
    if (res.status === 401 && !intento) { token = null; continue; }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Correo Argentino: ${data?.message || `HTTP ${res.status}`}`);
    return data;
  }
}

/** Comprueba las claves antes de guardarlas y devuelve el número de cliente de MiCorreo. */
export async function checkKeys({ apiUser, apiPassword, customerId, email, password }) {
  const keys = { apiUser, apiPassword };
  token = null;
  if (!customerId) customerId = (await call('POST', '/users/validate', { keys, body: { email, password } })).customerId;
  if (!customerId) throw new Error('Correo Argentino no encontró esa cuenta de MiCorreo.');
  await call('POST', '/rates', { keys, body: ratesBody(customerId, '1425', paquete([{ qty: 1, unit_price: 1 }])) });
  return String(customerId);
}

const ratesBody = (customerId, cp, p) => ({
  customerId, postalCodeOrigin: getSetting('shipping').origin.codigoPostal || '1900', postalCodeDestination: cp,
  dimensions: { weight: p.gramos, height: p.alto, width: p.ancho, length: p.largo },
});

/** Cotiza Paq.ar Clásico. Devuelve { domicilio, sucursal, days, source }: "micorreo" (en vivo) o "tabla" (lista de precios). */
export async function quote({ cp, items }) {
  const p = paquete(items);
  if (!provinciaDe(cp)) throw new Error('No encontramos ese código postal. Revisalo o escribinos por WhatsApp.');
  if (correoKeys.connected) {
    try {
      const { rates = [] } = await call('POST', '/rates', { body: ratesBody(correoKeys.all.customerId, cp, p), timeout: 8000 });
      const price = (t) => { const r = rates.find((x) => x.deliveredType === t && x.productType === 'CP'); return Number(r?.price) > 0 ? Math.ceil(Number(r.price)) : null; };
      if (price('D')) return { domicilio: price('D'), sucursal: price('S'), days: PLAZO, source: 'micorreo' };
      console.error('[correo] MiCorreo no devolvió precio a domicilio; se usa la tabla.');
    } catch (err) { console.error('[correo] cotización:', err.message, '· se usa la tabla.'); }
  }
  const ajuste = getSetting('shipping').correoAjuste;
  return { domicilio: tarifa({ cp, kind: 'domicilio', paquete: p, ajuste }), sucursal: tarifa({ cp, kind: 'sucursal', paquete: p, ajuste }), days: PLAZO, source: 'tabla' };
}

const agencias = new Map(); // provincia → { at, list }
/** Sucursales donde se puede retirar, primero las del código postal más parecido. */
export async function branches(cp) {
  const prov = provinciaDe(cp);
  if (!prov || !correoKeys.connected) return [];
  let c = agencias.get(prov);
  if (!c || Date.now() - c.at > 12 * 3600e3) {
    const data = await call('GET', `/agencies?${new URLSearchParams({ customerId: correoKeys.all.customerId, provinceCode: prov, services: 'pickup_availability' })}`);
    c = { at: Date.now(), list: (Array.isArray(data) ? data : []).filter((a) => a.code && a.status === 'ACTIVE' && a.services?.pickupAvailability !== false) };
    agencias.set(prov, c);
  }
  const cpOf = (a) => Number(String(a.location?.address?.postalCode || '').replace(/\D/g, '').slice(0, 4)) || 99999;
  return c.list.slice().sort((a, b) => Math.abs(cpOf(a) - cp) - Math.abs(cpOf(b) - cp)).slice(0, 15).map((a) => {
    const d = a.location?.address || {};
    return { id: String(a.code), nombre: a.name || 'Sucursal', direccion: [[d.streetName, d.streetNumber].filter(Boolean).join(' '), d.city || d.locality].filter(Boolean).join(', ') };
  });
}

/** Carga el envío en MiCorreo, donde queda pendiente de pago. */
export async function importShipment(order, items) {
  if (!correoKeys.connected) throw new Error('Correo Argentino: faltan las claves de MiCorreo. Se cargan en Configuración → Envíos.');
  const a = JSON.parse(order.shipping_address || '{}'), p = paquete(items);
  const { origin: o, sender: s } = getSetting('shipping');
  const sucursal = order.shipping_method === 'correo_sucursal';
  const corto = (v) => String(v || '').slice(0, 3);
  const conOrigen = o.calle && o.numero && o.localidad && provinciaDe(o.codigoPostal);
  const body = {
    customerId: correoKeys.all.customerId, extOrderId: order.number, orderNumber: order.number,
    // Sin remitente completo, MiCorreo usa el de la cuenta.
    ...(conOrigen ? { sender: { name: s.nombreCompleto, phone: null, cellPhone: s.telefono || null, email: s.email || null,
      originAddress: { streetName: o.calle, streetNumber: o.numero, floor: null, apartment: null, city: o.localidad, provinceCode: provinciaDe(o.codigoPostal), postalCode: o.codigoPostal } } } : {}),
    recipient: { name: order.name, phone: '', cellPhone: order.phone || '', email: order.email },
    shipping: {
      deliveryType: sucursal ? 'S' : 'D', agency: sucursal ? order.shipping_branch : null,
      address: sucursal ? null : { streetName: a.calle, streetNumber: a.numero, floor: corto(a.piso), apartment: corto(a.depto), city: a.localidad, provinceCode: provinciaDe(a.cp), postalCode: a.cp },
      weight: p.gramos, declaredValue: p.valor, height: p.alto, length: p.largo, width: p.ancho,
    },
  };
  // Si un intento anterior llegó pero se cortó la respuesta, MiCorreo avisa que ya lo tiene: está cargado.
  try { await call('POST', '/shipping/import', { body }); } catch (err) { if (!/ya fue importada/i.test(err.message)) throw err; }
}
