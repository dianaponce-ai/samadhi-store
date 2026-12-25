// Campaña con fechas: una franja arriba de todo y, si se elige, un % de descuento en toda la tienda.
// Se calcula en el momento, sin tocar los precios guardados: empieza y termina sola (hora argentina).
import { getSetting, setSetting } from './db.js';
import { HttpError } from './util.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Fecha de hoy en Argentina (UTC-3, sin horario de verano). */
export const todayAR = (now = Date.now()) => new Date(now - 3 * 3600e3).toISOString().slice(0, 10);

export const saleSettings = () => ({ on: false, text: '', percent: 0, starts: '', ends: '', festive: false, ...getSetting('sale') });
export function saleLive(now = Date.now()) {
  const s = saleSettings(), d = todayAR(now);
  return s.on && s.starts <= d && d <= s.ends ? s : null;
}
export const salePercent = (now) => saleLive(now)?.percent || 0;
/** Precio promocional vigente (el más bajo entre el de la prenda y el de la campaña), o null si no hay descuento. */
export function promoOf(v, pct = salePercent()) {
  const price = Number(v.price), own = v.promo_price == null ? price : Number(v.promo_price);
  // Redondea para abajo: el descuento nunca es menor al que se anuncia.
  const sale = pct ? Math.floor((price * (100 - pct)) / 10000) * 100 || price : price;
  const now = Math.min(own, sale);
  return now < price ? now : null;
}
export const priceNow = (v, pct) => promoOf(v, pct) ?? Number(v.price);

export function saveSale(b = {}) {
  const s = { on: !!b.on, text: String(b.text ?? '').trim().slice(0, 120), percent: Math.round(Number(b.percent) || 0), starts: String(b.starts || ''), ends: String(b.ends || ''), festive: !!b.festive };
  if (s.percent < 0 || s.percent > 90) throw new HttpError(422, 'El descuento va de 0 a 90%.');
  if (s.on) {
    if (!DAY.test(s.starts) || !DAY.test(s.ends)) throw new HttpError(422, 'Elegí desde qué día y hasta qué día.');
    if (s.ends < s.starts) throw new HttpError(422, 'La fecha de fin es anterior a la de inicio.');
    if (!s.text && !s.percent) throw new HttpError(422, 'Escribí el texto de la franja o poné un descuento.');
  }
  setSetting('sale', s);
  return { ...s, live: !!saleLive() };
}
