// Análisis para vender más: segmentos de clientas, rendimiento de prendas e ideas concretas.
// Sin dependencias: recibe filas de la base y devuelve números listos para el panel.
// Las fechas de la base están en UTC ("2026-10-21 18:30:00"); los días se cuentan en hora de Argentina (UTC-3).

const DAY = 864e5;
const TZ_MS = -3 * 3600e3;
export const SOLD = new Set(['paid', 'preparing', 'ready_pickup', 'shipped', 'delivered']);
const ms = (s) => (s ? Date.parse(String(s).replace(' ', 'T') + (/[zZ+]/.test(String(s).slice(10)) ? '' : 'Z')) : NaN);
const daysAgo = (s, now) => Math.floor((now - ms(s)) / DAY);
const local = (s) => new Date(ms(s) + TZ_MS);
const WEEK = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const validEmail = (e) => !!e && /@/.test(e) && !/^sin-email@/i.test(e);

// ── Segmentos de clientas ────────────────────────────────
export const SEGMENTS = {
  fieles: { label: 'Fieles', help: '3 compras o más y la última hace menos de 6 meses', tone: 'good' },
  recurrentes: { label: 'Recurrentes', help: '2 compras y la última hace menos de 6 meses', tone: 'good' },
  nuevas: { label: 'Nuevas', help: '1 compra en los últimos 90 días', tone: 'good' },
  una: { label: 'Compraron una vez', help: '1 compra, hace entre 3 meses y 1 año', tone: 'warn' },
  riesgo: { label: 'En riesgo', help: '2 compras o más y ninguna en los últimos 6 meses (pero sí en el último año)', tone: 'bad' },
  dormidas: { label: 'Dormidas', help: 'La última compra fue hace más de un año', tone: 'bad' },
  sin_compras: { label: 'Sin compras', help: 'Se registraron o empezaron una compra, pero nunca pagaron', tone: 'muted' },
};
export function segmentOf(c, now = Date.now()) {
  if (!c.orders) return 'sin_compras';
  const d = daysAgo(c.last_paid, now);
  if (d > 365) return 'dormidas';
  if (c.orders >= 2 && d > 180) return 'riesgo';
  if (c.orders >= 3) return 'fieles';
  if (c.orders === 2) return 'recurrentes';
  return d <= 90 ? 'nuevas' : 'una';
}

/**
 * Une clientas y pedidos pagados por email.
 * customers: [{ id, email, name, phone, created_at, marketing_opt_out }]
 * orders:    [{ email, name, phone, total, status, paid_at, created_at, customer_id }]
 */
export function customerTable(customers, orders, now = Date.now()) {
  const byEmail = new Map();
  for (const c of customers) {
    const email = String(c.email || '').toLowerCase();
    byEmail.set(email, { id: c.id, email, name: c.name || '', phone: c.phone || '', created_at: c.created_at, optOut: !!c.marketing_opt_out, birthday: c.birthday || null, orders: 0, spent: 0, first_paid: null, last_paid: null, last_order: null, paidDates: [] });
  }
  for (const o of orders) {
    const email = String(o.email || '').toLowerCase();
    if (!validEmail(email)) continue;
    let c = byEmail.get(email);
    if (!c) { c = { id: null, email, name: o.name || '', phone: o.phone || '', created_at: o.created_at, optOut: false, birthday: null, orders: 0, spent: 0, first_paid: null, last_paid: null, last_order: null, paidDates: [] }; byEmail.set(email, c); }
    if (!c.last_order || o.created_at > c.last_order) c.last_order = o.created_at;
    if (!c.name && o.name) c.name = o.name;
    if (!c.phone && o.phone) c.phone = o.phone;
    if (o.paid_at && SOLD.has(o.status)) {
      c.orders++; c.spent += o.total || 0; c.paidDates.push(o.paid_at);
      if (!c.first_paid || o.paid_at < c.first_paid) c.first_paid = o.paid_at;
      if (!c.last_paid || o.paid_at > c.last_paid) c.last_paid = o.paid_at;
    }
  }
  return [...byEmail.values()].filter((c) => validEmail(c.email)).map((c) => ({ ...c, segment: segmentOf(c, now) }));
}

export function customerInsights(table, now = Date.now()) {
  const buyers = table.filter((c) => c.orders);
  const revenue = buyers.reduce((a, c) => a + c.spent, 0);
  const segs = Object.entries(SEGMENTS).map(([key, s]) => {
    const list = table.filter((c) => c.segment === key);
    const value = list.reduce((a, c) => a + c.spent, 0);
    return { key, ...s, count: list.length, value, share: revenue ? value / revenue : 0, reachable: list.filter((c) => !c.optOut).length };
  });
  const repeat = buyers.filter((c) => c.orders >= 2);
  // Días entre una compra y la siguiente (de cada clienta que volvió).
  const gaps = [];
  for (const c of repeat) {
    const d = c.paidDates.map(ms).sort((a, b) => a - b);
    for (let i = 1; i < d.length; i++) gaps.push((d[i] - d[i - 1]) / DAY);
  }
  gaps.sort((a, b) => a - b);
  // Qué parte de las clientas nuevas de cada trimestre volvió a comprar dentro de los 90 días.
  const within90 = (c) => { const d = c.paidDates.map(ms).sort((a, b) => a - b); return d.length > 1 && d[1] - d[0] <= 90 * DAY; };
  const cohorts = new Map();
  for (const c of buyers) {
    const f = local(c.first_paid);
    const key = `${f.getUTCFullYear()}-T${Math.floor(f.getUTCMonth() / 3) + 1}`;
    const x = cohorts.get(key) || { key, nuevas: 0, volvieron: 0, maduro: now - ms(c.first_paid) > 90 * DAY };
    x.nuevas++; if (within90(c)) x.volvieron++;
    if (now - ms(c.first_paid) <= 90 * DAY) x.maduro = false;
    cohorts.set(key, x);
  }
  const months = new Map();
  for (const c of buyers) {
    const k = local(c.first_paid).toISOString().slice(0, 7);
    months.set(k, (months.get(k) || 0) + 1);
  }
  const top = [...buyers].sort((a, b) => b.spent - a.spent).slice(0, 15);
  const top20 = [...buyers].sort((a, b) => b.spent - a.spent).slice(0, Math.max(1, Math.round(buyers.length * 0.2)));
  return {
    totals: {
      customers: table.length, buyers: buyers.length, revenue,
      repeatRate: buyers.length ? repeat.length / buyers.length : 0,
      repeatRevenueShare: revenue ? repeat.reduce((a, c) => a + c.spent, 0) / revenue : 0,
      avgOrders: buyers.length ? buyers.reduce((a, c) => a + c.orders, 0) / buyers.length : 0,
      ltv: buyers.length ? Math.round(revenue / buyers.length) : 0,
      medianGap: gaps.length ? Math.round(gaps[Math.floor(gaps.length / 2)]) : null,
      top20Share: revenue ? top20.reduce((a, c) => a + c.spent, 0) / revenue : 0,
      optOut: table.filter((c) => c.optOut).length,
    },
    segments: segs,
    top: top.map(({ paidDates, ...c }) => c),
    cohorts: [...cohorts.values()].sort((a, b) => (a.key < b.key ? -1 : 1)).slice(-8),
    newByMonth: [...months.entries()].sort().slice(-12).map(([key, value]) => ({ key, value })),
  };
}

// ── Prendas: qué rota, qué se agota y qué está quieto ────
/**
 * products: [{ id, name, visible, image }]   variants: [{ product_id, color, size, price, promo_price, stock }]
 * sales:    [{ product_id, name, color, size, qty, unit_price, paid_at }] (solo pedidos pagados)
 */
export function productInsights(products, variants, sales, now = Date.now()) {
  const P = new Map(products.map((p) => [p.id, { ...p, stock: 0, unlimited: false, stockValue: 0, price: 0, u30: 0, u90: 0, u365: 0, r90: 0, r365: 0, lastSale: null, firstSale: null }]));
  for (const v of variants) {
    const p = P.get(v.product_id); if (!p) continue;
    const price = v.promo_price ?? v.price;
    p.price = Math.max(p.price, price || 0);
    if (v.stock === null || v.stock === undefined) p.unlimited = true;
    else if (v.stock > 0) { p.stock += v.stock; p.stockValue += v.stock * (price || 0); }
  }
  const sizes = new Map(), colors = new Map();
  for (const s of sales) {
    const d = daysAgo(s.paid_at, now);
    const p = P.get(s.product_id);
    if (p) {
      if (d <= 30) p.u30 += s.qty;
      if (d <= 90) { p.u90 += s.qty; p.r90 += s.qty * s.unit_price; }
      if (d <= 365) { p.u365 += s.qty; p.r365 += s.qty * s.unit_price; }
      if (!p.lastSale || s.paid_at > p.lastSale) p.lastSale = s.paid_at;
      if (!p.firstSale || s.paid_at < p.firstSale) p.firstSale = s.paid_at;
    }
    if (d <= 365) {
      if (s.size) { const x = sizes.get(s.size) || { label: s.size, units: 0, stock: 0 }; x.units += s.qty; sizes.set(s.size, x); }
      if (s.color) { const x = colors.get(s.color) || { label: s.color, units: 0, stock: 0 }; x.units += s.qty; colors.set(s.color, x); }
    }
  }
  for (const v of variants) {
    const p = P.get(v.product_id); if (!p?.visible || !(v.stock > 0)) continue;
    if (v.size) { const x = sizes.get(v.size) || { label: v.size, units: 0, stock: 0 }; x.stock += v.stock; sizes.set(v.size, x); }
    if (v.color) { const x = colors.get(v.color) || { label: v.color, units: 0, stock: 0 }; x.stock += v.stock; colors.set(v.color, x); }
  }
  const list = [...P.values()].map((p) => {
    const perDay = p.u90 / 90;
    const coverage = p.unlimited ? null : perDay > 0 ? Math.round(p.stock / perDay) : null;
    let tag = '';
    if (p.visible && !p.unlimited && p.stock === 0 && p.u90 > 0) tag = 'agotada';
    else if (p.visible && coverage !== null && coverage <= 21) tag = 'se_agota';
    else if (p.visible && p.stock > 0 && p.u90 === 0 && (!p.lastSale || daysAgo(p.lastSale, now) > 90)) tag = 'quieta';
    return { id: p.id, name: p.name, image: p.image, visible: !!p.visible, price: p.price, stock: p.unlimited ? null : p.stock, stockValue: p.stockValue, u30: p.u30, u90: p.u90, u365: p.u365, r90: p.r90, r365: p.r365, lastSale: p.lastSale, coverage, tag };
  });
  const by = (f, sort, n = 15) => list.filter(f).sort(sort).slice(0, n);
  const totalUnits365 = [...sizes.values()].reduce((a, x) => a + x.units, 0) || 1;
  const totalStockSizes = [...sizes.values()].reduce((a, x) => a + x.stock, 0) || 1;
  const sizeRows = [...sizes.values()].filter((x) => x.units || x.stock).map((x) => ({ ...x, soldShare: x.units / totalUnits365, stockShare: x.stock / totalStockSizes }))
    .sort((a, b) => b.units - a.units).slice(0, 14);
  const quietas = list.filter((p) => p.tag === 'quieta');
  return {
    totals: {
      visible: list.filter((p) => p.visible).length,
      selling90: list.filter((p) => p.u90 > 0).length,
      stockUnits: list.filter((p) => p.visible).reduce((a, p) => a + (p.stock || 0), 0),
      stockValue: list.filter((p) => p.visible).reduce((a, p) => a + p.stockValue, 0),
      quietValue: quietas.reduce((a, p) => a + p.stockValue, 0), quietCount: quietas.length,
      soldOutSelling: list.filter((p) => p.tag === 'agotada').length,
      runningOut: list.filter((p) => p.tag === 'se_agota').length,
    },
    top90: by((p) => p.u90 > 0, (a, b) => b.r90 - a.r90),
    runningOut: by((p) => p.tag === 'se_agota', (a, b) => a.coverage - b.coverage),
    soldOut: by((p) => p.tag === 'agotada', (a, b) => b.u90 - a.u90),
    quiet: by((p) => p.tag === 'quieta', (a, b) => b.stockValue - a.stockValue, 20),
    sizes: sizeRows,
    colors: [...colors.values()].filter((x) => x.units).sort((a, b) => b.units - a.units).slice(0, 10),
  };
}

// ── Cuándo compran ───────────────────────────────────────
export function timeInsights(orders, now = Date.now()) {
  const sold = orders.filter((o) => o.paid_at && SOLD.has(o.status) && daysAgo(o.paid_at, now) <= 365);
  const hours = Array.from({ length: 24 }, (_, h) => ({ label: `${h} h`, value: 0, count: 0 }));
  const week = WEEK.map((label) => ({ label, value: 0, count: 0 }));
  for (const o of sold) {
    const t = local(o.created_at || o.paid_at);
    hours[t.getUTCHours()].value += o.total; hours[t.getUTCHours()].count++;
    const w = local(o.paid_at); week[w.getUTCDay()].value += o.total; week[w.getUTCDay()].count++;
  }
  const tickets = sold.map((o) => o.total).sort((a, b) => a - b);
  const q = (f) => (tickets.length ? tickets[Math.min(tickets.length - 1, Math.floor(tickets.length * f))] : 0);
  return { hours, week: [...week.slice(1), week[0]], ticket: { p25: q(0.25), median: q(0.5), p75: q(0.75), n: tickets.length } };
}

// ── Ideas concretas ──────────────────────────────────────
export function salesIdeas({ cust, prod, time, carts = { active: 0, value: 0 }, tracking = {}, freeShippingFrom = 0, unpaid = { n: 0, of: 0 } }) {
  const ideas = [];
  const fmt = (n) => '$ ' + Math.round(Number(n) || 0).toLocaleString('es-AR');
  const pct = (x) => Math.round(x * 100) + '%';
  const seg = Object.fromEntries(cust.segments.map((s) => [s.key, s]));
  if (prod.totals.runningOut) ideas.push({ tone: 'bad', title: `${prod.totals.runningOut} ${prod.totals.runningOut === 1 ? 'prenda se agota' : 'prendas se agotan'} en menos de 3 semanas`, text: 'Al ritmo de venta de los últimos 90 días se quedan sin stock pronto. Conviene reponer o pedir a Lince antes de que se corte la venta.', link: '#analisis-productos', cta: 'Ver cuáles' });
  if (prod.totals.soldOutSelling) ideas.push({ tone: 'bad', title: `${prod.totals.soldOutSelling} ${prod.totals.soldOutSelling === 1 ? 'prenda que se vendía está agotada' : 'prendas que se vendían están agotadas'}`, text: 'Se vendieron en los últimos 90 días y hoy no tienen stock. Cada día sin stock es venta perdida.', link: '#analisis-productos', cta: 'Ver cuáles' });
  if (seg.riesgo?.count) ideas.push({ tone: 'warn', title: `${seg.riesgo.count} clientas que compraban seguido no vuelven hace más de 6 meses`, text: `Compraron 2 veces o más (${fmt(seg.riesgo.value)} en total). Un email con un cupón personal suele ser la forma más barata de recuperar ventas. ${seg.riesgo.reachable} aceptan emails.`, link: '#clientes/seg=riesgo', cta: 'Ver la lista' });
  if (seg.una?.count) ideas.push({ tone: 'warn', title: `${seg.una.count} clientas compraron una sola vez`, text: `La segunda compra es la más difícil. ${cust.totals.medianGap ? `Las que vuelven lo hacen, en la mitad de los casos, dentro de los ${cust.totals.medianGap} días: ` : ''}un mensaje con novedades o un beneficio para la segunda compra ayuda.`, link: '#clientes/seg=una', cta: 'Ver la lista' });
  if (prod.totals.quietCount) ideas.push({ tone: 'warn', title: `${fmt(prod.totals.quietValue)} en stock sin ventas en 90 días`, text: `${prod.totals.quietCount} prendas publicadas con stock no se vendieron en 3 meses. Probá destacarlas en un banner, armar looks con las más vendidas o una promo puntual.`, link: '#analisis-productos', cta: 'Ver cuáles' });
  if (carts.active) ideas.push({ tone: 'warn', title: `${fmt(carts.value)} esperando en ${carts.active} ${carts.active === 1 ? 'bolsa' : 'bolsas'} sin comprar`, text: 'Las clientas que dejaron su email reciben el recordatorio solo. Revisá que el email “Tenés un carrito esperándote” esté activado y que tenga un buen asunto.', link: '#carritos', cta: 'Ver carritos' });
  if (unpaid.of >= 10 && unpaid.n / unpaid.of > 0.3) ideas.push({ tone: 'warn', title: `${pct(unpaid.n / unpaid.of)} de los pedidos de los últimos 90 días quedaron sin pagar`, text: 'Puede ser el costo de envío, las cuotas o un problema con el pago. Revisá los pedidos “Esperando pago” y el email de pago pendiente.', link: '#pedidos', cta: 'Ver pedidos' });
  const bestDay = [...time.week].sort((a, b) => b.value - a.value)[0];
  const bestHours = [...time.hours].sort((a, b) => b.count - a.count).slice(0, 3).map((h) => h.label).sort((a, b) => parseInt(a) - parseInt(b));
  if (time.ticket.n >= 20) ideas.push({ tone: 'good', title: `El ${bestDay.label} es el día que más se vende`, text: `En el último año, la mayoría de los pedidos entran cerca de las ${bestHours.join(', ')}. Es un buen momento para publicar, mandar emails y subir la pauta.`, link: '#analisis-clientas', cta: 'Ver horarios' });
  if (freeShippingFrom && time.ticket.median && freeShippingFrom > time.ticket.median * 1.6) ideas.push({ tone: 'warn', title: 'El envío sin cargo queda lejos del ticket típico', text: `La mitad de los pedidos son de menos de ${fmt(time.ticket.median)} y el envío sin cargo arranca en ${fmt(freeShippingFrom)}. Bajarlo cerca de ${fmt(time.ticket.p75)} puede empujar a sumar una prenda más.`, link: '#envios', cta: 'Ver envíos' });
  else if (!freeShippingFrom && time.ticket.p75) ideas.push({ tone: 'good', title: 'Probá un monto de envío sin cargo', text: `Hoy no hay envío sin cargo. Ponerlo cerca de ${fmt(time.ticket.p75)} (lo que gasta 1 de cada 4 pedidos) suele subir el ticket promedio.`, link: '#envios', cta: 'Ver envíos' });
  if (cust.totals.buyers >= 20) ideas.push({ tone: 'good', title: `El ${pct(cust.totals.top20Share)} de la facturación viene del 20% de las clientas`, text: 'Cuidalas: avisales primero de la nueva temporada o dales acceso anticipado.', link: '#clientes/seg=fieles', cta: 'Ver las fieles' });
  if (!tracking.ga4Id && !tracking.gtmId) ideas.push({ tone: 'warn', title: 'Todavía no se mide de dónde vienen las visitas', text: 'Conectá Google Analytics o Tag Manager para saber qué redes, campañas y búsquedas traen ventas.', link: '#medicion', cta: 'Conectar' });
  return ideas;
}
