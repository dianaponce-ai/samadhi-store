// Medición de la tienda: carga Google Tag Manager, Google Analytics 4 y/o el píxel de Meta con los IDs que se cargan en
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
  if (cfg || !t || (!t.gtmId && !t.ga4Id && !t.metaPixelId)) return;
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
  if (/^\d{10,20}$/.test(t.metaPixelId || '')) {
    if (!W.fbq) {
      const f = W.fbq = W._fbq = function () { f.callMethod ? f.callMethod.apply(f, arguments) : f.queue.push(arguments); };
      f.push = f; f.loaded = true; f.version = '2.0'; f.queue = [];
      f.disablePushState = true; // la tienda cambia la dirección al abrir una prenda: eso ya se avisa como ViewContent
      addScript('https://connect.facebook.net/en_US/fbevents.js');
    }
    W.fbq('init', t.metaPixelId);
    W.fbq('track', 'PageView');
  }
}

export async function loadTrackingFromApi() {
  try { const r = await fetch('/api/tracking'); if (r.ok) loadTracking(await r.json()); } catch {}
}

// Los mismos eventos con los nombres de Meta. Los content_ids son los del catálogo (/api/catalogo.xml).
const META = { view_item: 'ViewContent', add_to_cart: 'AddToCart', begin_checkout: 'InitiateCheckout', purchase: 'Purchase' };
// Propios de la tienda: tocó el botón de pagar, y no pudo (con el motivo).
const META_OWN = { quiso_pagar: 'QuisoPagar', no_pudo_pagar: 'NoPudoPagar' };
function trackMeta(event, p) {
  if (!cfg.metaPixelId || !W.fbq) return;
  if (event === 'no_pudo_pagar') { W.fbq('trackCustom', META_OWN[event], { motivo: p.motivo }); return; }
  if (!META[event] && !META_OWN[event]) return;
  const items = (p.items || []).filter((i) => i.item_id);
  const data = { currency: p.currency, value: p.value, content_type: 'product', content_ids: items.map((i) => i.item_id), contents: items.map((i) => ({ id: i.item_id, quantity: i.quantity || 1, item_price: i.price })) };
  if (items.length === 1) data.content_name = items[0].item_name;
  if (p.transaction_id) W.fbq('track', META[event], data, { eventID: 'pedido-' + p.transaction_id }); else W.fbq(META[event] ? 'track' : 'trackCustom', META[event] || META_OWN[event], data);
}

/** Evento de comercio electrónico con el formato de GA4 (view_item, add_to_cart, begin_checkout, purchase), más quiso_pagar y no_pudo_pagar. */
export function track(event, params = {}) {
  if (!cfg || cfg.ecommerce === false) return;
  const ecommerce = { currency: 'ARS', ...params };
  if (cfg.gtmId) { W.dataLayer.push({ ecommerce: null }); W.dataLayer.push({ event, ecommerce }); }
  if (cfg.ga4Id && W.gtag) W.gtag('event', event, ecommerce);
  trackMeta(event, ecommerce);
}

// La compra se avisa una sola vez por pedido (aunque la clienta vuelva a abrir el link).
export function trackPurchaseOnce(order) {
  if (!cfg) return;
  const key = 'samadhi-ga-' + order.number;
  try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch {}
  track('purchase', {
    transaction_id: order.number, value: order.total, shipping: order.shippingCost || 0, discount: order.discount || 0,
    items: (order.items || []).map((i) => ({ item_id: i.variant_id ? 'sam-' + i.variant_id : undefined, item_name: i.name, item_variant: i.variant_label, price: i.unit_price, quantity: i.qty })),
  });
}
