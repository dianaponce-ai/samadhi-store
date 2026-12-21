// Medición de la tienda: carga Google Tag Manager y/o Google Analytics 4 con los IDs que se cargan en
// Panel → Configuración → Medición, y manda los eventos de compra (ver prenda, sumar a la bolsa, iniciar compra, compra).
const W = window;
W.dataLayer = W.dataLayer || [];
let cfg = null;

function addScript(src) {
  const s = document.createElement('script');
  s.async = true; s.src = src;
  document.head.appendChild(s);
}

export function loadTracking(t) {
  if (cfg || !t || (!t.gtmId && !t.ga4Id)) return;
  cfg = t;
  if (/^GTM-[A-Z0-9]+$/.test(t.gtmId || '')) {
    W.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    addScript('https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(t.gtmId));
  }
  if (/^G-[A-Z0-9]+$/.test(t.ga4Id || '')) {
    W.gtag = W.gtag || function () { W.dataLayer.push(arguments); };
    W.gtag('js', new Date());
    W.gtag('config', t.ga4Id);
    addScript('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(t.ga4Id));
  }
}

export async function loadTrackingFromApi() {
  try { const r = await fetch('/api/tracking'); if (r.ok) loadTracking(await r.json()); } catch {}
}

/** Evento de comercio electrónico con el formato de GA4 (view_item, add_to_cart, begin_checkout, purchase). */
export function track(event, params = {}) {
  if (!cfg || cfg.ecommerce === false) return;
  const ecommerce = { currency: 'ARS', ...params };
  if (cfg.gtmId) { W.dataLayer.push({ ecommerce: null }); W.dataLayer.push({ event, ecommerce }); }
  if (cfg.ga4Id && W.gtag) W.gtag('event', event, ecommerce);
}

// La compra se avisa una sola vez por pedido (aunque la clienta vuelva a abrir el link).
export function trackPurchaseOnce(order) {
  if (!cfg) return;
  const key = 'samadhi-ga-' + order.number;
  try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch {}
  track('purchase', {
    transaction_id: order.number, value: order.total, shipping: order.shippingCost || 0, discount: order.discount || 0,
    items: (order.items || []).map((i) => ({ item_name: i.name, item_variant: i.variant_label, price: i.unit_price, quantity: i.qty })),
  });
}
