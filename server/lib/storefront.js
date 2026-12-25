// Lo que leen los anuncios y los buscadores: la página de cada prenda con su propia dirección
// (/productos/<slug>/, la misma que usaba Tiendanube) y el catálogo para Meta y Google Merchant Center.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { config, ROOT } from './config.js';
import { publicCatalog } from './catalog.js';

// Los enlaces del catálogo van siempre al dominio propio: es el que está verificado en Meta y en Google.
export const SITE = /vercel\.app$/.test(config.publicUrl) ? 'https://www.samadhistyle.com.ar' : config.publicUrl;
const abs = (u) => (/^https?:/.test(u) ? u : `${SITE}/${String(u).replace(/^\//, '')}`);
// Las fotos están guardadas en WebP y Meta sólo acepta JPEG o PNG: para los catálogos salen por /fotos/, convertidas.
export const photo = (u) => (/^\/uploads\/.+\.webp$/i.test(u) ? `${SITE}/fotos/${u.slice(9)}.jpg` : abs(u));
const esc = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
const xml = (s) => esc(String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''));
const money = (n) => `${Number(n).toFixed(2)} ARS`;
const inStock = (v) => v.stock === null || v.stock > 0;

/** Identificador de cada variante en los catálogos. El píxel manda este mismo dato (feedId en store.js): si cambia uno, cambia el otro. */
export const feedId = (variantId) => `sam-${variantId}`;
export const productUrl = (slug) => `${SITE}/productos/${slug}/`;

const describe = (p) => (String(p.desc || '').replace(/\s+/g, ' ').trim() || `${p.name} · Samadhi Style`).slice(0, 4900);

/** Catálogo en el formato RSS de Google, que también lee Meta. Una entrada por variante, agrupadas por prenda. */
export function productFeed() {
  const { products, categories } = publicCatalog();
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const items = [];
  for (const p of products) {
    if (!p.images.length) continue;
    for (const v of p.variants) {
      const own = p.colorImages[v.color] || [];
      const pics = [...new Set([...own, ...p.images])];
      const tag = (k, val) => (val ? `<g:${k}>${xml(val)}</g:${k}>` : '');
      items.push(`<item>${[
        tag('id', feedId(v.id)), tag('item_group_id', `sam-p-${p.id}`), tag('title', p.name.slice(0, 150)), tag('description', describe(p)),
        tag('link', productUrl(p.slug)), tag('image_link', photo(pics[0])), ...pics.slice(1, 10).map((u) => tag('additional_image_link', photo(u))),
        tag('availability', inStock(v) ? 'in stock' : 'out of stock'), tag('condition', 'new'), tag('brand', 'Samadhi Style'), tag('identifier_exists', 'no'),
        tag('price', money(v.price)), v.promo ? tag('sale_price', money(v.promo)) : '',
        tag('color', v.color), tag('size', v.size), tag('gender', 'female'), tag('age_group', 'adult'),
        tag('product_type', p.categories.map((id) => catName.get(id)).filter(Boolean).join(' > ')),
        // Los conjuntos SS27 de Meta filtran por esta etiqueta; los productos que venían de Tiendanube no la tienen.
        tag('custom_label_0', p.isNew ? 'Tienda SS27' : 'Tienda'),
      ].join('')}</item>`);
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>Samadhi Style</title><link>${SITE}/</link><description>Catálogo de Samadhi Style</description>\n${items.join('\n')}\n</channel></rss>`;
}

let shell = null;
const indexHtml = () => (shell ??= readFileSync(path.join(ROOT, 'public/index.html'), 'utf8'));

/** La tienda con título, foto, precio y stock de la prenda ya escritos, para la vista previa de los enlaces y para Google. */
export function storePage(slug = '') {
  const p = slug ? publicCatalog().products.find((x) => x.slug === slug) : null;
  if (!p) return { found: false, html: indexHtml().replace('</head>', '<meta name="robots" content="noindex">\n</head>') };
  const url = productUrl(p.slug), img = p.images[0] ? photo(p.images[0]) : '', title = `${p.name} · Samadhi Style`, desc = describe(p).slice(0, 200);
  const ld = {
    '@context': 'https://schema.org', '@type': 'Product', name: p.name, description: describe(p), image: p.images.slice(0, 5).map(photo), url,
    brand: { '@type': 'Brand', name: 'Samadhi Style' },
    offers: p.variants.map((v) => ({
      '@type': 'Offer', sku: feedId(v.id), url, priceCurrency: 'ARS', price: (v.promo ?? v.price).toFixed(2),
      itemCondition: 'https://schema.org/NewCondition', availability: `https://schema.org/${inStock(v) ? 'InStock' : 'OutOfStock'}`,
    })),
  };
  const head = [
    `<link rel="canonical" href="${esc(url)}">`,
    `<meta property="og:type" content="product">`, `<meta property="og:title" content="${esc(title)}">`, `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:url" content="${esc(url)}">`, img && `<meta property="og:image" content="${esc(img)}">`,
    `<meta property="product:price:amount" content="${(p.promo ?? p.price).toFixed(2)}">`, '<meta property="product:price:currency" content="ARS">',
    `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`,
  ].filter(Boolean).join('\n');
  const html = indexHtml()
    .replace(/<title>[^<]*<\/title>/, () => `<title>${esc(title)}</title>`)
    .replace(/<meta name="description"[^>]*>/, () => `<meta name="description" content="${esc(desc)}">`)
    .replace('</head>', () => `${head}\n</head>`);
  return { found: true, html };
}
