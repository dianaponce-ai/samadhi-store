// Embudo de compras (Panel → Estadísticas → Embudo de compras): hasta qué paso llegó la visita y, si no pudo pagar, por qué.
// Va un código al azar que dura 24 h, sin datos de la clienta. Lo usan la tienda (store.js) y la página del pedido (pedido.html).
// En la vista previa este archivo no se carga: ahí no se mide nada.
const STEP = { tienda: 1, prenda: 2, bolsa: 3, compra: 4, entrega: 5, intento: 6, pedido: 7 };
const KEY = 'samadhi-visita', FROM = 'samadhi-origen', DAY = 864e5;
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

// De dónde vino: se lee al entrar, porque la dirección cambia al abrir una prenda. Vale 30 días.
let origin = read(FROM);
{
  const p = new URLSearchParams(location.search), src = (p.get('utm_source') || '').toLowerCase(), med = (p.get('utm_medium') || '').toLowerCase();
  const organic = /^(organic|organico|bio|social|referral|perfil|historia|stories)$/.test(med);
  const canal = organic ? '' : p.get('fbclid') || /^(facebook|instagram|fb|ig|meta)$/.test(src) ? 'Meta' : p.get('gclid') || p.get('gbraid') || p.get('wbraid') || src === 'google' ? 'Google' : '';
  if (canal || src) { origin = { canal: canal || 'Otro', campania: p.get('utm_campaign') || '', at: Date.now() }; save(FROM, origin); }
}
if (origin && Date.now() - origin.at > 30 * DAY) origin = null;

let v = read(KEY);
if (!v?.id || Date.now() - v.at > DAY) v = { id: Array.from(crypto.getRandomValues(new Uint8Array(10)), (x) => x.toString(16).padStart(2, '0')).join(''), at: Date.now(), paso: 0, orden: 0, motivo: '', whatsapp: false, avisos: [] };
function send() {
  v.orden++; save(KEY, v);
  const body = { id: v.id, paso: v.paso, orden: v.orden, motivo: v.motivo, whatsapp: v.whatsapp, origen: { canal: origin?.canal || 'Otro', campania: origin?.campania || '' } };
  try { fetch('/api/visita', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => {}); } catch {}
}

window.__SAMADHI_VISITA = {
  id: v.id,
  /** Avanza al paso (nunca retrocede) y borra el problema anterior. Devuelve true la primera vez que llega. */
  step(name) { const n = STEP[name]; if (n <= v.paso) return false; v.paso = n; v.motivo = ''; send(); return true; },
  /** No pudo seguir: queda el motivo. Devuelve true la primera vez que aparece ese motivo (para avisar a Meta y Google). */
  problem(motivo) {
    if (!v.paso) return false; // abrió el link del pedido en otro navegador: no es una visita a la tienda
    if (v.motivo !== motivo) { v.motivo = motivo; send(); }
    if (v.avisos.includes(motivo)) return false;
    v.avisos.push(motivo); save(KEY, v);
    return true;
  },
  /** Se resolvió el problema (cualquiera, o sólo los de la lista). */
  solved(...list) { if (v.motivo && (!list.length || list.includes(v.motivo))) { v.motivo = ''; send(); } },
  whatsapp() { if (!v.whatsapp) { v.whatsapp = true; v.paso = v.paso || 1; send(); } },
};
