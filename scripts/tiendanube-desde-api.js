// Convierte el catálogo leído del administrador de Tiendanube (data/import/tiendanube-api.json)
// en los tres archivos que usa el importador:
//   data/import/tiendanube-productos.csv  (mismo formato que Productos > Exportar)
//   data/import/fotos-tiendanube.txt      (fotos de cada producto, en orden)
//   data/import/fotos-colores.txt         (la foto que Tiendanube asigna a cada color)
// Uso: node scripts/tiendanube-desde-api.js [archivo.json]
//
// Formato del JSON (un objeto por producto):
//   h: identificador de URL, n: nombre, d: descripción HTML, pub: publicado, fs: envío gratis, vis: visible/hidden,
//   st/sd: título y descripción SEO, at: nombres de las propiedades (ej. ["Color","Talle"]),
//   c: categorías ("PADRE > HIJA"), im: [[id, archivo]], v: [[valores], precio, promo, stock|null, sku, barcode, peso, ancho, alto, prof, id_foto, visible]
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from '../server/lib/config.js';

const src = process.argv[2] || path.join(ROOT, 'data/import/tiendanube-api.json');
const products = JSON.parse(readFileSync(src, 'utf8'));

// Ruta completa de cada categoría ("COLECCION SS'27 > DENIM > SALTAN PEPA"), como la exporta Tiendanube.
const parentOf = new Map();
for (const p of products) for (const c of p.c) {
  const [a, b] = c.split(' > ');
  if (b !== undefined) parentOf.set(b.trim(), a.trim());
}
const fullPath = (label) => {
  const parts = label.split(' > ').map((s) => s.trim());
  const seen = new Set(parts);
  while (parentOf.has(parts[0]) && !seen.has(parentOf.get(parts[0]))) { parts.unshift(parentOf.get(parts[0])); seen.add(parts[0]); }
  return parts.join(' > ');
};
// Solo las hojas: si un producto está en "A" y en "A > B", Tiendanube exporta "A > B".
const leafPaths = (labels) => {
  const paths = [...new Set(labels.map(fullPath))];
  return paths.filter((x) => !paths.some((y) => y !== x && y.startsWith(x + ' > ')));
};

const q = (s) => {
  const t = String(s ?? '');
  return /[;"\n\r]/.test(t) || t === '' ? `"${t.replace(/"/g, '""')}"` : t;
};
const money = (x) => (x === null || x === undefined || x === '' || Number(x) === 0 ? '' : Number(x).toFixed(2));
const HEAD = ['Identificador de URL', 'Nombre', 'Categorías', 'Nombre de propiedad 1', 'Valor de propiedad 1', 'Nombre de propiedad 2', 'Valor de propiedad 2',
  'Nombre de propiedad 3', 'Valor de propiedad 3', 'Precio', 'Precio promocional', 'Peso (kg)', 'Alto (cm)', 'Ancho (cm)', 'Profundidad (cm)', 'Stock', 'SKU',
  'Código de barras', 'Mostrar en tienda', 'Envío sin cargo', 'Descripción', 'Tags', 'Título para SEO', 'Descripción para SEO', 'Marca', 'Producto Físico',
  'MPN (Número de pieza del fabricante)', 'Sexo', 'Rango de edad', 'Costo', 'Visibilidad'];

const lines = [HEAD.map(q).join(';')];
const photoLines = [];
const colorLines = ['# Foto de cada color (la que Tiendanube asigna a la variante). Formato: slug<TAB>Color<TAB>archivo',
  '# Al elegir ese color en la tienda, esta foto se muestra primero.'];
let variants = 0, photos = 0, colorPhotos = 0;

for (const p of products) {
  const show = p.pub && p.vis !== 'hidden';
  const imgById = new Map(p.im.map(([id, f]) => [String(id), f]));
  const colorIdx = p.at.findIndex((a) => a.trim().toLowerCase() === 'color');
  const byColor = new Map();
  p.v.forEach((v, i) => {
    const [vals, price, promo, stock, sku, barcode, weight, width, height, depth, imageId] = v;
    const props = [0, 1, 2].flatMap((k) => (p.at[k] ? [p.at[k], vals[k] ?? ''] : ['', '']));
    const first = i === 0;
    lines.push([
      p.h, first ? p.n : '', first ? leafPaths(p.c).join(', ') : '', ...props,
      money(price), money(promo), weight ?? '', height ?? '', width ?? '', depth ?? '', stock === null || stock === undefined ? '' : stock, sku || '', barcode || '',
      first ? (show ? 'SI' : 'NO') : '', first ? (p.fs ? 'SI' : 'NO') : '', first ? p.d : '', first ? (p.tags || '') : '', first ? p.st : '', first ? p.sd : '',
      '', first ? 'SI' : '', '', '', '', '0.00', first ? (show ? 'Visible' : 'Oculto') : '',
    ].map(q).join(';'));
    variants++;
    if (colorIdx >= 0 && imageId && imgById.has(String(imageId))) {
      const color = vals[colorIdx];
      if (color && !byColor.has(color)) byColor.set(color, imgById.get(String(imageId)));
    }
  });
  if (p.im.length) { photoLines.push([p.h, ...p.im.map(([, f]) => f + '.webp')].join(' ')); photos += p.im.length; }
  for (const [color, f] of byColor) { colorLines.push(`${p.h}\t${color}\t${f}.webp`); colorPhotos++; }
}

const dir = path.join(ROOT, 'data/import');
writeFileSync(path.join(dir, 'tiendanube-productos.csv'), lines.join('\n') + '\n');
writeFileSync(path.join(dir, 'fotos-tiendanube.txt'), photoLines.join('\n') + '\n');
writeFileSync(path.join(dir, 'fotos-colores.txt'), colorLines.join('\n') + '\n');
console.log(`${products.length} productos, ${variants} variantes, ${photos} fotos, ${colorPhotos} fotos por color.`);
