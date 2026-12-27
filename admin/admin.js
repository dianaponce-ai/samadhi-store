// Panel de administración de Samadhi Style
// Se puede montar dentro de otra página (vista previa): window.__ADMIN_EMBED = { root, api, exit, link }.
const EMBED = window.__ADMIN_EMBED || null;
const ROOT = EMBED?.root || document;
const $ = (s, el = ROOT) => el.querySelector(s);
const $$ = (s, el = ROOT) => [...el.querySelectorAll(s)];
let ME = { role: 'admin' };
const isAdmin = () => ME.role === 'admin';
let embedHash = 'resumen';
const currentHash = () => (EMBED ? embedHash : location.hash.slice(1));
function navTo(h) {
  if (EMBED) { embedHash = h; route(); } else location.hash = h;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => '$ ' + Math.round(Number(n) || 0).toLocaleString('es-AR');
const num = (n) => Number(n || 0).toLocaleString('es-AR');
const date = (s) => (s ? new Date(s.replace(' ', 'T') + (s.includes('Z') || s.includes('+') ? '' : 'Z')).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
const day = (s) => (s ? new Date(s + 'T12:00:00').toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) : '');
const thumb = (u) => (u || '').replace(/-1024-1024\.webp$/, '-320-0.webp');

let toastT;
function toast(msg, bad = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast on' + (bad ? ' bad' : '');
  clearTimeout(toastT); toastT = setTimeout(() => (t.className = 'toast'), 2600);
}

async function api(path, { method = 'GET', body, raw, type } = {}) {
  const opts = { method, headers: { 'x-samadhi-admin': '1' } };
  if (raw) { opts.body = raw; opts.headers['Content-Type'] = type || 'application/octet-stream'; }
  else if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
  if (EMBED) return EMBED.api(path, { method, body, raw, type });
  const res = await fetch('/api/admin' + path, opts);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') { showLogin(); throw new Error(data.error || 'Tu sesión venció.'); }
  if (!res.ok) throw new Error(data.error || 'No se pudo completar. Probá de nuevo.');
  return data;
}

// ── Sesión ───────────────────────────────────────────────
async function showLogin() {
  if (EMBED) return EMBED.exit();
  $('#app').hidden = true; $('#login').hidden = false;
  try { const r = await fetch('/api/admin/setup-needed').then((r) => r.json()); $('#lHint').hidden = !r.needed; } catch {}
  $('#lEmail').focus();
}
// Ojito: muestra u oculta la contraseña.
function showPass(input, on) {
  const b = $('[data-eye]', input.parentElement);
  input.type = on ? 'text' : 'password';
  b.setAttribute('aria-pressed', on);
  b.setAttribute('aria-label', on ? 'Ocultar contraseña' : 'Mostrar contraseña');
}
$$('#login [data-eye]').forEach((b) => b.addEventListener('click', () => { const i = $('input', b.parentElement); showPass(i, i.type === 'password'); }));
// Pantallas del ingreso: entrar, pedir el link por email y elegir la contraseña nueva.
let resetToken = '';
function loginView(id) {
  $$('#login form').forEach((f) => (f.hidden = f.id !== id));
  $$('#login .err').forEach((p) => (p.textContent = ''));
  $$('#login .pw input').forEach((i) => { i.value = ''; showPass(i, false); });
  $('#lOk').hidden = true;
  if (id === 'forgotForm') {
    $('#fOk').hidden = true;
    for (const s of ['#fText', '#fField', '#fSend']) $(s).hidden = false;
    $('#fEmail').value = $('#lEmail').value;
  }
  $(`#${id} input`).focus();
}
$$('#login [data-login]').forEach((b) => b.addEventListener('click', () => loginView(b.dataset.login)));
async function authPost(path, body) {
  const res = await fetch('/api/auth' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'No se pudo completar. Probá de nuevo.');
  return data;
}
$('#forgotForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#fErr').textContent = '';
  if (!$('#fEmail').value.trim() || !$('#fEmail').checkValidity()) { $('#fErr').textContent = 'Revisá el email.'; return; }
  $('#fSend').disabled = true;
  try {
    const r = await authPost('/forgot', { email: $('#fEmail').value });
    $('#fOk').textContent = r.message; $('#fOk').hidden = false;
    for (const s of ['#fText', '#fField', '#fSend']) $(s).hidden = true;
  } catch (err) { $('#fErr').textContent = err.message; }
  $('#fSend').disabled = false;
});
$('#resetForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#rErr').textContent = '';
  $('#rSave').disabled = true;
  try {
    await authPost('/reset', { token: resetToken, password: $('#rPass').value });
    resetToken = '';
    await showLogin();
    loginView('loginForm');
    $('#lOk').textContent = 'Listo, ya podés entrar con tu contraseña nueva.'; $('#lOk').hidden = false;
  } catch (err) { $('#rErr').textContent = err.message; }
  $('#rSave').disabled = false;
});
// Link del email de recuperación: /admin/?reset=…
function openReset() {
  resetToken = new URLSearchParams(location.search).get('reset');
  history.replaceState(null, '', location.pathname + location.hash);
  $('#app').hidden = true; $('#login').hidden = false;
  loginView('resetForm');
}
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#lErr').textContent = '';
  try {
    await api('/login', { method: 'POST', body: { email: $('#lEmail').value, password: $('#lPass').value } });
    $('#lPass').value = '';
    showPass($('#lPass'), false);
    $('#lOk').hidden = true;
    boot();
  } catch (err) { $('#lErr').textContent = err.message; }
});
$('#logout').addEventListener('click', async () => {
  if (EMBED) return EMBED.exit(true);
  await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
  location.href = '/';
});
// Links internos del panel (#seccion) y links a la tienda o a archivos.
ROOT.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a) return;
  const href = a.getAttribute('href');
  if (href.startsWith('#') && EMBED) { e.preventDefault(); navTo(href.slice(1)); }
  else if (href.startsWith('/') && EMBED) { e.preventDefault(); const msg = EMBED.link(href); if (msg) toast(msg); }
});

// ── Navegación ───────────────────────────────────────────
// El menú se agrupa en CRM, E-commerce, Configuración y Estadísticas. Cada sección tiene un nombre único.
const NAV = [
  { items: [['resumen', 'Resumen']] },
  { key: 'crm', label: 'CRM', items: [['clientes', 'Clientes'], ['correos', 'Emails'], ...(EMBED ? [] : [['promociones', 'Promociones']])] },
  { key: 'ecommerce', label: 'E-commerce', items: [['pedidos', 'Pedidos'], ['productos', 'Productos'], ['stock', 'Stock y precios'], ['categorias', 'Categorías'], ['carritos', 'Carritos abandonados'], ['cupones', 'Cupones'], ['arrepentimientos', 'Arrepentimientos'], ['probador', 'Probador']] },
  { key: 'config', label: 'Configuración', items: [['tienda', 'Datos de la tienda'], ['envios', 'Envíos'], ['pagos', 'Pagos'], ['contenido', 'Contenido'], ['banners', 'Banners'], ['emails', 'Plantillas de email'], ['medicion', 'Analytics y Tag Manager'], ['lince', 'Lince'], ['importar', 'Importar'], ['usuarios', 'Usuarios']] },
  { key: 'stats', label: 'Estadísticas', items: [...(EMBED ? [] : [['embudo', 'Embudo de compras']]), ['ideas', 'Ideas para vender más'], ['estadisticas', 'Ventas'], ['analisis-productos', 'Análisis de prendas'], ['analisis-clientas', 'Análisis de clientas']] },
];
// Secciones que solo ve el rol Administrador. El gerente maneja pedidos, catálogo, clientes, cupones y banners.
const ADMIN_ONLY = new Set(['tienda', 'envios', 'pagos', 'contenido', 'emails', 'promociones', 'medicion', 'importar', 'usuarios', 'embudo']);
let toShip = 0;
const navClosed = (() => { try { return new Set(JSON.parse(localStorage.getItem('samadhi-nav-closed') || '[]')); } catch { return new Set(); } })();
function renderNav(active) {
  const btn = ([k, l]) => `<button data-nav="${k}" ${k === active ? 'aria-current="page"' : ''}>${l}${k === 'pedidos' && toShip ? `<span class="count">${toShip}</span>` : ''}</button>`;
  $('#nav').innerHTML = NAV.map((g) => {
    const items = g.items.filter(([k]) => isAdmin() || !ADMIN_ONLY.has(k));
    if (!items.length) return '';
    if (!g.label) return `<div class="nav-group">${items.map(btn).join('')}</div>`;
    const open = !navClosed.has(g.key) || items.some(([k]) => k === active);
    return `<div class="nav-group${open ? ' open' : ''}"><button class="nav-head" data-group="${g.key}" aria-expanded="${open}"><span>${g.label}</span><i aria-hidden="true"></i></button>
      <div class="nav-items">${items.map(btn).join('')}</div></div>`;
  }).join('');
}
$('#nav').addEventListener('click', (e) => {
  const g = e.target.closest('[data-group]');
  if (g) {
    const wrap = g.parentElement, open = !wrap.classList.contains('open');
    wrap.classList.toggle('open', open); g.setAttribute('aria-expanded', open);
    if (open) navClosed.delete(g.dataset.group); else navClosed.add(g.dataset.group);
    try { localStorage.setItem('samadhi-nav-closed', JSON.stringify([...navClosed])); } catch {}
    return;
  }
  const b = e.target.closest('[data-nav]'); if (b) navTo(b.dataset.nav);
});
if (!EMBED) window.addEventListener('hashchange', route);

function route() {
  let [sec = 'resumen', id] = currentHash().split('/');
  if (sec === 'configuracion') sec = 'tienda'; // dirección vieja
  if (ADMIN_ONLY.has(sec) && !isAdmin()) sec = 'resumen';
  const map = { pedido: 'pedidos', producto: 'productos', cliente: 'clientes' };
  renderNav(map[sec] || sec);
  const view = $('#view');
  view.onchange = null;
  view.innerHTML = '<p class="muted">Cargando…</p>';
  const fn = {
    resumen: viewDashboard, pedidos: viewOrders, pedido: () => viewOrder(id), productos: viewProducts, producto: () => viewProduct(id),
    stock: viewStock, categorias: viewCategories, clientes: () => viewCustomers(id), cliente: () => viewCustomer(id), cupones: viewCoupons,
    banners: viewBanners, importar: viewImport, tienda: () => viewSettings('tienda'), envios: () => viewSettings('envios'), pagos: () => viewSettings('pagos'),
    usuarios: viewUsers, emails: viewEmails, correos: viewCrmEmails, promociones: () => viewPromos(id), medicion: viewTracking, carritos: viewCarts, lince: viewLince, estadisticas: viewStats, embudo: viewFunnel,
    'analisis-productos': viewProductInsights, 'analisis-clientas': viewCustomerInsights, ideas: viewIdeas,
    contenido: viewContent, probador: viewTryon, arrepentimientos: viewWithdrawals,
  }[sec] || viewDashboard;
  Promise.resolve(fn()).catch((err) => { view.innerHTML = `<div class="notice">${esc(err.message)}</div>`; });
  view.focus({ preventScroll: true });
  if (EMBED) EMBED.scrollTop?.(); else window.scrollTo(0, 0);
}

const STATUS = { pending_payment: 'Esperando pago', paid: 'Pagado', preparing: 'En preparación', ready_pickup: 'Listo para retirar', shipped: 'Despachado', delivered: 'Entregado', cancelled: 'Cancelado', refunded: 'Devuelto' };
const pill = (s) => `<span class="pill s-${s}">${STATUS[s] || s}</span>`;
const METHOD = { correo_domicilio: 'Correo · domicilio', correo_sucursal: 'Correo · sucursal', andreani_domicilio: 'Correo · domicilio', andreani_sucursal: 'Correo · sucursal', retiro: 'Retiro' };

// Confirmación en la página (el panel no usa ventanas emergentes).
function confirmInline(anchor, message, onYes, yesLabel = 'Confirmar') {
  const box = document.createElement('div');
  box.className = 'confirm';
  box.innerHTML = `<span>${esc(message)}</span><button class="btn sm danger" data-yes>${esc(yesLabel)}</button><button class="btn sm" data-no>Cancelar</button>`;
  anchor.after(box);
  anchor.hidden = true;
  box.querySelector('[data-no]').onclick = () => { box.remove(); anchor.hidden = false; };
  box.querySelector('[data-yes]').onclick = async () => { box.querySelectorAll('button').forEach((b) => (b.disabled = true)); try { await onYes(); } finally { box.remove(); anchor.hidden = false; } };
}

/** Clave nueva para otra persona: se escribe a la vista, porque hay que pasársela. */
function passwordInline(anchor, path, done) {
  const box = document.createElement('form');
  box.className = 'confirm pw'; box.noValidate = true;
  box.innerHTML = `<span>Clave nueva (al menos 10 caracteres). Pasásela vos; se cierran sus sesiones abiertas.</span><input type="text" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="Clave nueva" style="width:auto;flex:1;min-width:160px"><button class="btn sm primary" type="submit">Guardar</button><button class="btn sm" type="button">Cancelar</button><span class="err" role="alert"></span>`;
  anchor.after(box); anchor.hidden = true;
  const input = box.querySelector('input'), close = () => { box.remove(); anchor.hidden = false; };
  input.focus();
  box.querySelector('[type=button]').onclick = close;
  box.onsubmit = async (e) => {
    e.preventDefault();
    try { await api(path, { method: 'PUT', body: { password: input.value.trim() } }); toast('Clave cambiada'); close(); done?.(); } catch (err) { box.querySelector('.err').textContent = err.message; }
  };
}

// ── Resumen ──────────────────────────────────────────────
async function viewDashboard() {
  const d = await api('/dashboard');
  toShip = d.toShip; renderNav('resumen');
  const days = [];
  for (let i = 29; i >= 0; i--) { const dt = new Date(Date.now() - i * 864e5); days.push(dt.toISOString().slice(0, 10)); }
  const byDay = Object.fromEntries(d.daily.map((r) => [r.day, r.total]));
  const max = Math.max(1, ...days.map((k) => byDay[k] || 0));
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Resumen</h1><div class="sub">${num(d.catalog.visible)} productos publicados · ${num(d.catalog.soldOut)} agotados</div></div>
      <div class="actions"><a class="btn primary" href="#pedidos">${d.toShip ? `Despachar ${d.toShip} pedido${d.toShip > 1 ? 's' : ''}` : 'Ver pedidos'}</a></div></div>
    <div class="grid g4">
      <div class="card kpi accent"><div class="l">Para despachar</div><div class="v">${num(d.toShip)}</div><div class="l">pagados sin enviar</div></div>
      <div class="card kpi"><div class="l">Ventas hoy</div><div class="v">${fmt(d.today.total)}</div><div class="l">${num(d.today.orders)} pedidos</div></div>
      <div class="card kpi"><div class="l">Últimos 7 días</div><div class="v">${fmt(d.week.total)}</div><div class="l">${num(d.week.orders)} pedidos</div></div>
      <div class="card kpi"><div class="l">Últimos 30 días</div><div class="v">${fmt(d.month.total)}</div><div class="l">${num(d.month.orders)} pedidos · ticket ${fmt(d.month.orders ? d.month.total / d.month.orders : 0)}</div></div>
    </div>
    <div class="grid g3" style="margin-top:14px">
      <div class="card"><h2>Ventas por día · 30 días</h2>
        <div class="bars" role="img" aria-label="Ventas diarias de los últimos 30 días">${days.map((k) => `<div style="height:${((byDay[k] || 0) / max) * 100}%" title="${day(k)}: ${fmt(byDay[k] || 0)}"></div>`).join('')}</div>
        <div class="bars-x"><span>${day(days[0])}</span><span>${day(days[14])}</span><span>hoy</span></div>
      </div>
      <div class="card"><h2>Más vendidos · 30 días</h2>${d.top.length ? `<table>${d.top.map((t) => `<tr><td>${esc(t.name)}</td><td class="r n">${t.qty} u.</td></tr>`).join('')}</table>` : '<p class="muted">Todavía no hay ventas en este período.</p>'}</div>
    </div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card"><h2>Últimos pedidos</h2>${d.recent.length ? `<table>${d.recent.map((o) => `<tr class="click" data-href="#pedido/${o.id}"><td><b>${esc(o.number)}</b><div class="small muted">${esc(o.name)}</div></td><td>${pill(o.status)}</td><td class="r n">${fmt(o.total)}</td></tr>`).join('')}</table>` : '<p class="muted">Cuando entre el primer pedido lo vas a ver acá.</p>'}</div>
      <div class="card"><h2>Por agotarse</h2>${d.lowStock.length ? `<table>${d.lowStock.map((v) => `<tr class="click" data-href="#producto/${v.product_id}"><td>${esc(v.name)}<div class="small muted">${esc([v.color, v.size].filter(Boolean).join(' · '))}</div></td><td class="r"><span class="pill s-low">${v.stock} u.</span></td></tr>`).join('')}</table>` : '<p class="muted">Ninguna variante publicada tiene 1 o 2 unidades.</p>'}</div>
    </div>`;
}
ROOT.addEventListener('click', (e) => { const r = e.target.closest('[data-href]'); if (r && !e.target.closest('button, a, input')) navTo(r.dataset.href.slice(1)); });

// ── Pedidos ──────────────────────────────────────────────
const ordersState = { status: '', q: '', page: 1 };
async function viewOrders() {
  const qs = new URLSearchParams({ status: ordersState.status, q: ordersState.q, page: ordersState.page });
  const d = await api('/orders?' + qs);
  const dash = await api('/dashboard'); toShip = dash.toShip; renderNav('pedidos');
  const counts = dash.byStatus;
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Pedidos</h1><div class="sub">${num(d.total)} ${ordersState.status ? STATUS[ordersState.status].toLowerCase() : 'en total'}</div></div>
      <div class="actions"><a class="btn" href="/api/admin/orders.csv">Descargar planilla</a></div></div>
    <div class="tabs">${[['', 'Todos'], ...Object.entries(STATUS)].map(([k, l]) => `<button class="${ordersState.status === k ? 'on' : ''}" data-st="${k}">${l}${k && counts[k] ? `<span class="c">${counts[k]}</span>` : ''}</button>`).join('')}</div>
    <div class="toolbar"><input id="oq" type="search" placeholder="Buscar por número, nombre, email o envío" value="${esc(ordersState.q)}"></div>
    ${d.rows.length ? `<div class="tablewrap"><table><thead><tr><th>Pedido</th><th>Fecha</th><th>Clienta</th><th>Entrega</th><th>Estado</th><th class="r">Total</th></tr></thead><tbody>
      ${d.rows.map((o) => `<tr class="click" data-href="#pedido/${o.id}"><td><b>${esc(o.number)}</b><div class="small muted">${o.units} u.</div></td><td class="small">${date(o.created_at)}</td>
        <td>${esc(o.name)}<div class="small muted">${esc(o.email)}</div></td><td class="small">${METHOD[o.shipping_method] || ''}${o.andreani_number ? `<div class="muted">${esc(o.andreani_number)}</div>` : ''}</td>
        <td>${pill(o.status)}${o.receipts && o.status === 'pending_payment' ? '<div class="small" style="margin-top:4px">Con comprobante</div>' : ''}</td><td class="r n">${fmt(o.total)}</td></tr>`).join('')}</tbody></table></div>
      ${d.total > 50 ? `<div class="actions" style="margin-top:12px">${ordersState.page > 1 ? '<button class="btn" data-pg="-1">Anteriores</button>' : ''}${ordersState.page * 50 < d.total ? '<button class="btn" data-pg="1">Siguientes</button>' : ''}</div>` : ''}`
      : '<div class="card empty">No hay pedidos con ese filtro.</div>'}`;
  $$('[data-st]').forEach((b) => (b.onclick = () => { ordersState.status = b.dataset.st; ordersState.page = 1; viewOrders(); }));
  $$('[data-pg]').forEach((b) => (b.onclick = () => { ordersState.page += Number(b.dataset.pg); viewOrders(); }));
  let t; $('#oq').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { ordersState.q = e.target.value; ordersState.page = 1; viewOrders().then(() => { const i = $('#oq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 300); };
}

const NEXT = {
  pending_payment: [['paid', 'Marcar como pagado'], ['cancelled', 'Cancelar pedido']],
  paid: [['preparing', 'Pasar a preparación']],
  preparing: [],
  ready_pickup: [['delivered', 'Marcar entregado']],
  shipped: [['delivered', 'Marcar entregado']],
  delivered: [],
  cancelled: [],
  refunded: [],
};
async function viewOrder(id) {
  const o = await api('/orders/' + id);
  const a = o.shipping_address;
  const isDelivery = o.shipping_method !== 'retiro', isBranch = o.shipping_method.endsWith('_sucursal');
  const toShip = isDelivery && ['paid', 'preparing'].includes(o.status);
  const next = [...NEXT[o.status]];
  if (o.status === 'preparing' || o.status === 'paid') next.push(isDelivery ? ['shipped', 'Marcar despachado'] : ['ready_pickup', 'Listo para retirar']);
  $('#view').innerHTML = `
    <div class="page-head"><div><a class="small linkish" href="#pedidos">← Pedidos</a><h1 style="margin-top:8px">${esc(o.number)}</h1><div class="sub">${date(o.created_at)} · ${pill(o.status)}</div></div>
      <div class="actions" id="stActions">${next.map(([s, l]) => `<button class="btn ${s === 'cancelled' ? 'danger' : 'primary'}" data-set="${s}">${l}</button>`).join('')}</div></div>
    ${o.events.some((e) => e.kind === 'alert') ? `<div class="notice" style="margin-bottom:14px">${o.events.filter((e) => e.kind === 'alert').map((e) => esc(e.message)).join('<br>')}</div>` : ''}
    <div class="grid g3">
      <div class="grid" style="align-content:start">
        <div class="card"><h2>Prendas</h2><table>${o.items.map((i) => `<tr><td style="width:52px">${i.image ? `<img class="thumb" src="${esc(thumb(i.image))}" alt="">` : ''}</td><td>${esc(i.name)}<div class="small muted">${esc(i.variant_label)}${i.sku ? ' · ' + esc(i.sku) : ''}</div></td><td class="n">${i.qty} × ${fmt(i.unit_price)}</td><td class="r n">${fmt(i.qty * i.unit_price)}</td></tr>`).join('')}
          <tr><td></td><td colspan="2" class="muted">Productos</td><td class="r n">${fmt(o.subtotal)}</td></tr>
          ${o.discount ? `<tr><td></td><td colspan="2" class="muted">Cupón ${esc(o.coupon_code)}</td><td class="r n">− ${fmt(o.discount)}</td></tr>` : ''}
          <tr><td></td><td colspan="2" class="muted">Envío</td><td class="r n">${fmt(o.shipping_cost)}</td></tr>
          <tr><td></td><td colspan="2"><b>Total</b></td><td class="r n"><b>${fmt(o.total)}</b></td></tr></table></div>
        <div class="card"><h2>Envío</h2>
          <dl class="kv"><dt>Entrega</dt><dd>${esc(o.methodLabel)}</dd>
          ${isDelivery && !isBranch ? `<dt>Dirección</dt><dd>${esc(`${a.calle} ${a.numero}${a.piso ? ', piso ' + a.piso : ''}${a.depto ? ' ' + a.depto : ''}`)}<br>${esc(`${a.cp} ${a.localidad}, ${a.provincia}`)}${a.referencia ? `<br><span class="muted">${esc(a.referencia)}</span>` : ''}</dd>` : ''}
          ${isBranch ? `<dt>Sucursal</dt><dd>${esc(o.shipping_branch)} · CP ${esc(a.cp)}</dd>` : ''}
          ${o.andreani_number ? `<dt>Seguimiento</dt><dd><b>${esc(o.andreani_number)}</b> · <a class="linkish" href="${esc(o.trackingUrl)}" target="_blank" rel="noopener">ver en Correo Argentino</a></dd>` : ''}
          ${o.tracking_status ? `<dt>Último estado</dt><dd>${esc(o.tracking_status)}</dd>` : ''}</dl>
          ${isDelivery ? `<div class="actions" style="margin-top:14px">
              <a class="btn ${toShip ? 'primary' : ''}" href="/api/admin/orders/${o.id}/label" target="_blank" rel="noopener">Imprimir rótulo</a>
              ${toShip && o.micorreo?.connected && !o.micorreo_at ? '<button class="btn" id="mkShip">Cargar en MiCorreo</button>' : ''}
              ${toShip ? `<a class="btn" href="${esc(o.micorreo?.web || '')}" target="_blank" rel="noopener">Abrir MiCorreo</a>` : ''}</div>
            ${toShip ? `<p class="small muted" style="margin:10px 0 0">${o.micorreo_at ? 'Ya está cargado en MiCorreo. Pagalo ahí y bajá el rótulo con código de barras.' : 'Si pagás el envío en MiCorreo, pegá en la bolsa el rótulo con código de barras que te da MiCorreo: es el que aceptan en la sucursal.'}</p>` : ''}
            <label class="fl" style="margin-top:12px"><span>Número de seguimiento</span><span class="copyrow"><input id="trkNum" value="${esc(o.andreani_number)}" autocomplete="off" placeholder="El que te da Correo Argentino"><button class="btn sm" id="trk">Guardar</button></span>
              ${toShip && !o.andreani_number ? '<span class="help">Guardalo antes de marcar el pedido como despachado: así le llega por email a la clienta.</span>' : ''}</label>` : ''}
          ${o.tracking_events.length ? `<ul class="timeline" style="margin-top:14px">${o.tracking_events.slice().reverse().map((e) => `<li><span class="small muted">${esc(String(e.fecha).replace('T', ' ').slice(0, 16))}</span><span>${esc(e.estado)}${e.sucursal ? ` · ${esc(e.sucursal)}` : ''}</span></li>`).join('')}</ul>` : ''}
        </div>
        <div class="card"><h2>Historial</h2><ul class="timeline">${o.events.map((e) => `<li><span class="small muted">${date(e.at)}</span><span class="k-${e.kind}">${esc(e.message)}</span></li>`).join('')}</ul></div>
      </div>
      <div class="grid" style="align-content:start">
        <div class="card"><h2>Clienta</h2><dl class="kv"><dt>Nombre</dt><dd><a class="linkish" href="#cliente/${o.customer_id}">${esc(o.name)}</a> <span class="small muted">(${o.customerOrders} pedido${o.customerOrders > 1 ? 's' : ''})</span></dd>
          <dt>Email</dt><dd>${esc(o.email)}</dd><dt>Teléfono</dt><dd>${esc(o.phone)}</dd><dt>DNI</dt><dd>${esc(o.dni)}</dd>
          ${o.customer_note ? `<dt>Mensaje</dt><dd>${esc(o.customer_note)}</dd>` : ''}</dl></div>
        <div class="card"><h2>Pago</h2><dl class="kv"><dt>${o.payment_method === 'transferencia' ? 'Transferencia' : 'Mercado Pago'}</dt><dd>${o.payment_method === 'transferencia' && o.status === 'pending_payment' ? (o.receipts?.length ? 'La clienta subió el comprobante. Fijate que el dinero haya entrado y tocá “Marcar como pagado”.' : 'Esperando el comprobante. Cuando llegue, tocá “Marcar como pagado”.') : esc(o.paymentLabel)}</dd>${o.receipts?.length ? `<dt>Comprobante${o.receipts.length > 1 ? 's' : ''}</dt><dd>${o.receipts.map((r) => `<a class="linkish" href="/api/admin/orders/${o.id}/receipts/${r.id}" target="_blank" rel="noopener">Ver ${r.type === 'application/pdf' ? 'PDF' : 'foto'}</a> <span class="small muted">${date(r.at)}</span>`).join('<br>')}</dd>` : ''}${o.payment_id ? `<dt>N.º de pago</dt><dd>${esc(o.payment_id)}</dd>` : ''}${o.payment_method ? `<dt>Medio</dt><dd>${esc(o.payment_method)}</dd>` : ''}${o.paid_at ? `<dt>Acreditado</dt><dd>${date(o.paid_at)}</dd>` : ''}</dl>
          <div class="actions" style="margin-top:12px">${o.payment_id && !o.payment_id.startsWith('SIM') ? '<button class="btn sm" id="syncPay">Consultar en Mercado Pago</button>' : ''}
          ${isAdmin() && o.paid_at && !['refunded', 'cancelled'].includes(o.status) ? '<button class="btn sm danger" id="refund">Devolver el dinero</button>' : ''}</div></div>
        <div class="card"><h2>Nota interna</h2><textarea id="note" rows="4" placeholder="Solo la ve el equipo.">${esc(o.internal_note)}</textarea><div class="actions" style="margin-top:8px"><button class="btn sm" id="saveNote">Guardar nota</button></div></div>
      </div>
    </div>`;
  const reload = () => viewOrder(id);
  const act = async (btn, fn, ok) => { btn.disabled = true; try { await fn(); toast(ok); reload(); } catch (e) { toast(e.message, true); btn.disabled = false; } };
  $$('[data-set]').forEach((b) => (b.onclick = () => {
    const go = () => act(b, () => api(`/orders/${id}/status`, { method: 'POST', body: { status: b.dataset.set } }), 'Pedido actualizado');
    if (b.dataset.set === 'cancelled') confirmInline(b, 'El pedido se cancela y, si había descontado stock, se repone.', go, 'Cancelar pedido'); else go();
  }));
  $('#mkShip')?.addEventListener('click', (e) => act(e.target, () => api(`/orders/${id}/shipment`, { method: 'POST' }), 'Envío cargado en MiCorreo'));
  $('#trk')?.addEventListener('click', (e) => act(e.target, () => api(`/orders/${id}/tracking`, { method: 'POST', body: { number: $('#trkNum').value } }), 'Número guardado'));
  $('#syncPay')?.addEventListener('click', (e) => act(e.target, () => api(`/orders/${id}/sync-payment`, { method: 'POST' }), 'Pago consultado'));
  $('#saveNote').onclick = (e) => act(e.target, () => api(`/orders/${id}/note`, { method: 'POST', body: { note: $('#note').value } }), 'Nota guardada');
  $('#refund')?.addEventListener('click', (e) => confirmInline(e.target, `Se devuelven ${fmt(o.total)} por Mercado Pago y el stock vuelve a la tienda.`, () => act(e.target, () => api(`/orders/${id}/refund`, { method: 'POST', body: {} }), 'Devolución pedida'), 'Devolver'));
}

// ── Productos ────────────────────────────────────────────
const prodState = { q: '', category: '', visible: '', sel: new Set() };
async function viewProducts() {
  const qs = new URLSearchParams({ q: prodState.q, category: prodState.category, visible: prodState.visible });
  const d = await api('/products?' + qs);
  const stockCell = (p) => (p.unlimited ? '<span class="muted">sin límite</span>' : p.stock > 0 ? `${p.stock} u.` : '<span class="pill s-low">Agotado</span>');
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Productos</h1><div class="sub">${d.rows.length} resultado${d.rows.length === 1 ? '' : 's'}</div></div><div class="actions"><a class="btn primary" href="#producto/nuevo">Nuevo producto</a></div></div>
    <div class="toolbar">
      <input id="pq" type="search" placeholder="Buscar por nombre o artículo" value="${esc(prodState.q)}">
      <select id="pcat"><option value="">Todas las categorías</option>${d.categories.map((c) => `<option value="${c.id}" ${String(c.id) === prodState.category ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      <select id="pvis"><option value="">Publicados y ocultos</option><option value="1" ${prodState.visible === '1' ? 'selected' : ''}>Publicados</option><option value="0" ${prodState.visible === '0' ? 'selected' : ''}>Ocultos</option></select>
    </div>
    <div class="toolbar" id="bulk" ${prodState.sel.size ? '' : 'hidden'}>
      <b id="selN">${prodState.sel.size} elegidos</b>
      <button class="btn sm" data-bulk="show">Publicar</button><button class="btn sm" data-bulk="hide">Ocultar</button>
      <button class="btn sm" data-bulk="feature">Destacar</button><button class="btn sm" data-bulk="unfeature">Quitar destacado</button>
      <input id="bpct" type="number" min="1" max="90" placeholder="% off" style="width:90px;min-width:0"><button class="btn sm" data-bulk="discount">Aplicar descuento</button>
      <button class="btn sm" data-bulk="clear-discount">Quitar descuento</button>
      ${isAdmin() ? '<button class="btn sm danger" id="bulkDel">Eliminar</button>' : ''}
    </div>
    <div class="tablewrap"><table><thead><tr><th><input type="checkbox" id="selAll" aria-label="Elegir todos"></th><th></th><th>Producto</th><th>Colección</th><th class="r">Precio</th><th class="r">Stock</th><th>Estado</th>${isAdmin() ? '<th></th>' : ''}</tr></thead><tbody>
    ${d.rows.map((p) => `<tr class="click" data-href="#producto/${p.id}"><td><input type="checkbox" data-sel="${p.id}" ${prodState.sel.has(p.id) ? 'checked' : ''} aria-label="Elegir ${esc(p.name)}"></td>
      <td style="width:52px">${p.image ? `<img class="thumb" src="${esc(thumb(p.image))}" alt="" loading="lazy">` : '<div class="thumb"></div>'}</td>
      <td><b>${esc(p.name)}</b><div class="small muted">${esc(p.ref_code || p.slug)} · ${p.variants} variantes</div></td>
      <td class="small">${esc(p.collection)}</td>
      <td class="r n">${fmt(p.price)}${p.list_price > p.price ? `<div class="small muted"><s>${fmt(p.list_price)}</s></div>` : ''}</td>
      <td class="r n">${stockCell(p)}</td>
      <td>${p.visible ? '<span class="pill s-delivered">Publicado</span>' : '<span class="pill s-cancelled">Oculto</span>'}${p.featured ? ' <span class="pill s-preparing">Destacado</span>' : ''}</td>
      ${isAdmin() ? `<td class="r"><button class="btn sm danger" data-pdel="${p.id}" aria-label="Eliminar ${esc(p.name)}">Eliminar</button></td>` : ''}</tr>`).join('')}
    </tbody></table></div>`;
  let t;
  $('#pq').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { prodState.q = e.target.value; viewProducts().then(() => { const i = $('#pq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 300); };
  $('#pcat').onchange = (e) => { prodState.category = e.target.value; viewProducts(); };
  $('#pvis').onchange = (e) => { prodState.visible = e.target.value; viewProducts(); };
  const syncBulk = () => { $('#bulk').hidden = !prodState.sel.size; $('#selN').textContent = `${prodState.sel.size} elegidos`; };
  $$('[data-sel]').forEach((c) => (c.onchange = () => { c.checked ? prodState.sel.add(Number(c.dataset.sel)) : prodState.sel.delete(Number(c.dataset.sel)); syncBulk(); }));
  $('#selAll').onchange = (e) => { $$('[data-sel]').forEach((c) => { c.checked = e.target.checked; e.target.checked ? prodState.sel.add(Number(c.dataset.sel)) : prodState.sel.delete(Number(c.dataset.sel)); }); syncBulk(); };
  $$('[data-bulk]').forEach((b) => (b.onclick = async () => {
    const action = b.dataset.bulk;
    const percent = Number($('#bpct').value);
    if (action === 'discount' && !(percent > 0)) return toast('Escribí el porcentaje de descuento.', true);
    try { const r = await api('/products/bulk', { method: 'POST', body: { ids: [...prodState.sel], action, percent } }); toast(`${r.count} productos actualizados`); prodState.sel.clear(); viewProducts(); }
    catch (e) { toast(e.message, true); }
  }));
  // Eliminar: de a uno desde la fila o varios desde la selección (solo administración)
  $$('[data-pdel]').forEach((b) => (b.onclick = () => confirmInline(b, 'Se borra con sus variantes y fotos. Los pedidos viejos no cambian.', async () => {
    try { await api('/products/' + b.dataset.pdel, { method: 'DELETE' }); prodState.sel.delete(Number(b.dataset.pdel)); toast('Producto eliminado'); viewProducts(); }
    catch (e) { toast(e.message, true); }
  }, 'Eliminar')));
  $('#bulkDel')?.addEventListener('click', (e) => {
    const n = prodState.sel.size;
    confirmInline(e.target, `Se borran ${n} producto${n === 1 ? '' : 's'} con sus variantes y fotos. Los pedidos viejos no cambian. Para sacarlos de la tienda sin borrarlos usá "Ocultar".`, async () => {
      try { const r = await api('/products/bulk', { method: 'POST', body: { ids: [...prodState.sel], action: 'delete' } }); toast(`${r.count} producto${r.count === 1 ? '' : 's'} eliminado${r.count === 1 ? '' : 's'}`); prodState.sel.clear(); viewProducts(); }
      catch (err) { toast(err.message, true); }
    }, `Eliminar ${n}`);
  });
}

async function viewProduct(id) {
  const isNew = id === 'nuevo';
  const cats = await api('/categories');
  const p = isNew ? { name: '', slug: '', ref_code: '', description: '', collection: '', visible: 1, featured: 0, free_shipping: 0, weight_kg: 0.5, height_cm: 5, width_cm: 30, depth_cm: 30, variants: [{ color: '', size: 'M', other: '', price: '', promo_price: '', stock: '', sku: '' }], images: [], categories: [], sold: 0 } : await api('/products/' + id);
  const state = { images: [...p.images], imageColors: { ...(p.imageColors || {}) }, variants: p.variants.map((v) => ({ ...v })) };
  const vRow = (v, i) => `<tr data-vi="${i}"><td><input data-f="color" value="${esc(v.color)}" placeholder="Color"></td><td><input data-f="size" value="${esc(v.size)}" placeholder="Talle" style="width:70px"></td>
    <td><input data-f="other" value="${esc(v.other || '')}" placeholder="—"></td><td><input data-f="price" type="number" min="0" value="${v.price ?? ''}" style="width:110px"></td>
    <td><input data-f="promo_price" type="number" min="0" value="${v.promo_price ?? ''}" style="width:110px" placeholder="—"></td>
    <td><input data-f="stock" type="number" min="0" value="${v.stock ?? ''}" style="width:80px" placeholder="∞"></td><td><input data-f="sku" value="${esc(v.sku || '')}" style="width:110px"></td>
    <td><button class="btn sm" data-vdel="${i}" aria-label="Quitar variante">✕</button></td></tr>`;
  // Cada foto puede quedar atada a un color: al elegir ese color en la tienda se muestra primero.
  const colorsNow = () => [...new Set(state.variants.map((v) => String(v.color || '').trim()).filter(Boolean))];
  const colorSel = (u) => { const cs = colorsNow(); if (cs.length < 2) return ''; const cur = state.imageColors[u] || ''; return `<select class="im-color" data-icolor="${esc(u)}" aria-label="Color de esta foto"><option value="">Todos los colores</option>${cs.map((c) => `<option ${c === cur ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`; };
  const imgsHTML = () => state.images.map((u, i) => `<div class="im ${i === 0 ? 'first' : ''}"><img src="${esc(thumb(u))}" alt="">${colorSel(u)}<div class="ops"><button data-left="${i}" aria-label="Mover antes" ${i ? '' : 'disabled'}>←</button><button data-idel="${i}">Quitar</button><button data-right="${i}" aria-label="Mover después" ${i < state.images.length - 1 ? '' : 'disabled'}>→</button></div></div>`).join('') || '<p class="muted">Sin fotos todavía.</p>';
  $('#view').innerHTML = `
    <div class="page-head"><div><a class="small linkish" href="#productos">← Productos</a><h1 style="margin-top:8px">${isNew ? 'Nuevo producto' : esc(p.name)}</h1>${isNew ? '' : `<div class="sub">${p.sold} vendidos · <a class="linkish" href="/#p/${esc(p.slug)}" target="_blank" rel="noopener">ver en la tienda</a></div>`}</div>
      <div class="actions">${isNew || !isAdmin() ? '' : '<button class="btn danger" id="del">Eliminar</button>'}<button class="btn primary" id="save">Guardar</button></div></div>
    <p class="err" id="perr" role="alert"></p>
    <div class="grid g3">
      <div class="grid" style="align-content:start">
        <div class="card form"><h2>Datos</h2>
          <label class="fl"><span>Nombre</span><input id="p-name" value="${esc(p.name)}"></label>
          <div class="row"><label class="fl"><span>Artículo</span><input id="p-ref" value="${esc(p.ref_code)}" placeholder="S27VE66"></label><label class="fl"><span>Colección</span><input id="p-coll" value="${esc(p.collection)}" placeholder="SS'27"></label></div>
          <label class="fl"><span>Descripción y medidas</span><textarea id="p-desc" rows="7">${esc(p.description)}</textarea></label>
        </div>
        <div class="card"><h2>Fotos</h2><div class="imgs" id="imgs">${imgsHTML()}</div>
          <div class="toolbar" style="margin:14px 0 0"><input id="imgUrl" placeholder="Pegá el link de una foto"><button class="btn sm" id="addUrl">Agregar link</button>
          <label class="btn sm">Subir foto<input id="imgFile" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden></label></div></div>
        <div class="card"><h2>Variantes, precio y stock</h2><p class="hint" style="margin-bottom:10px">Stock vacío = sin límite. Precio promocional vacío = sin descuento.</p>
          <div class="tablewrap" style="border:0"><table class="vtable"><thead><tr><th>Color</th><th>Talle</th><th>Otro</th><th>Precio</th><th>Promo</th><th>Stock</th><th>SKU</th><th></th></tr></thead><tbody id="vrows">${state.variants.map(vRow).join('')}</tbody></table></div>
          <div class="actions" style="margin-top:10px"><button class="btn sm" id="addV">Agregar variante</button></div></div>
      </div>
      <div class="grid" style="align-content:start">
        <div class="card form"><h2>Publicación</h2>
          <label class="check"><input type="checkbox" id="p-vis" ${p.visible ? 'checked' : ''}> Publicado en la tienda</label>
          <label class="check"><input type="checkbox" id="p-feat" ${p.featured ? 'checked' : ''}> Destacado</label>
          <label class="check"><input type="checkbox" id="p-free" ${p.free_shipping ? 'checked' : ''}> Envío sin cargo</label>
        </div>
        <div class="card"><h2>Categorías</h2><div class="chips">${cats.map((c) => `<label><input type="checkbox" value="${c.id}" data-cat ${p.categories.includes(c.id) ? 'checked' : ''}>${esc(c.name)}</label>`).join('')}</div></div>
        <div class="card form"><h2>Paquete para el envío</h2><div class="row">
          <label class="fl"><span>Peso (kg)</span><input id="p-w" type="number" step="0.05" value="${p.weight_kg}"></label><label class="fl"><span>Alto (cm)</span><input id="p-h" type="number" value="${p.height_cm}"></label>
          <label class="fl"><span>Ancho (cm)</span><input id="p-wi" type="number" value="${p.width_cm}"></label><label class="fl"><span>Largo (cm)</span><input id="p-d" type="number" value="${p.depth_cm}"></label></div></div>
        <div class="card form"><h2>Buscadores</h2><label class="fl"><span>Dirección (URL)</span><input id="p-slug" value="${esc(p.slug)}" placeholder="se arma con el nombre"></label>
          <label class="fl"><span>Título</span><input id="p-seot" value="${esc(p.seo_title || '')}"></label><label class="fl"><span>Descripción</span><textarea id="p-seod" rows="2">${esc(p.seo_description || '')}</textarea></label></div>
      </div>
    </div>`;
  const readVariants = () => { state.variants = $$('#vrows tr').map((tr) => { const i = Number(tr.dataset.vi); const v = { ...state.variants[i] }; $$('[data-f]', tr).forEach((inp) => (v[inp.dataset.f] = inp.value)); return v; }); };
  const redrawV = () => { $('#vrows').innerHTML = state.variants.map(vRow).join(''); };
  const redrawI = () => { $('#imgs').innerHTML = imgsHTML(); };
  $('#addV').onclick = () => { readVariants(); const last = state.variants[state.variants.length - 1] || {}; state.variants.push({ color: last.color || '', size: '', other: '', price: last.price || '', promo_price: last.promo_price || '', stock: '', sku: '' }); redrawV(); };
  $('#vrows').onclick = (e) => { const b = e.target.closest('[data-vdel]'); if (!b) return; readVariants(); state.variants.splice(Number(b.dataset.vdel), 1); redrawV(); };
  $('#imgs').onchange = (e) => { const sel = e.target.closest('[data-icolor]'); if (!sel) return; if (sel.value) state.imageColors[sel.dataset.icolor] = sel.value; else delete state.imageColors[sel.dataset.icolor]; };
  $('#imgs').onclick = (e) => {
    const t = e.target;
    if (t.dataset.idel) { state.images.splice(Number(t.dataset.idel), 1); redrawI(); }
    if (t.dataset.left) { const i = Number(t.dataset.left); [state.images[i - 1], state.images[i]] = [state.images[i], state.images[i - 1]]; redrawI(); }
    if (t.dataset.right) { const i = Number(t.dataset.right); [state.images[i + 1], state.images[i]] = [state.images[i], state.images[i + 1]]; redrawI(); }
  };
  $('#addUrl').onclick = () => { const u = $('#imgUrl').value.trim(); if (!/^https?:\/\/|^\/uploads\//.test(u)) return toast('Pegá un link que empiece con https://', true); state.images.push(u); $('#imgUrl').value = ''; redrawI(); };
  $('#imgFile').onchange = async (e) => {
    for (const f of e.target.files) {
      try { const r = await api('/uploads', { method: 'POST', raw: f, type: f.type }); state.images.push(r.url); redrawI(); }
      catch (err) { toast(err.message, true); }
    }
    e.target.value = '';
  };
  $('#save').onclick = async (e) => {
    readVariants();
    const body = {
      name: $('#p-name').value, ref_code: $('#p-ref').value, collection: $('#p-coll').value, description: $('#p-desc').value,
      visible: $('#p-vis').checked, featured: $('#p-feat').checked, free_shipping: $('#p-free').checked,
      categories: $$('[data-cat]:checked').map((c) => Number(c.value)), images: state.images, imageColors: Object.fromEntries(Object.entries(state.imageColors).filter(([u]) => state.images.includes(u))), variants: state.variants,
      weight_kg: $('#p-w').value, height_cm: $('#p-h').value, width_cm: $('#p-wi').value, depth_cm: $('#p-d').value,
      slug: $('#p-slug').value, seo_title: $('#p-seot').value, seo_description: $('#p-seod').value,
    };
    e.target.disabled = true; $('#perr').textContent = '';
    try { const r = await api(isNew ? '/products' : '/products/' + id, { method: isNew ? 'POST' : 'PUT', body }); toast('Producto guardado'); if (isNew) navTo('producto/' + r.id); else viewProduct(id); }
    catch (err) { $('#perr').textContent = err.message; e.target.disabled = false; }
  };
  $('#del')?.addEventListener('click', (e) => confirmInline(e.target, 'Se borra el producto con sus variantes y fotos. Los pedidos viejos no cambian. Si solo querés sacarlo de la tienda, destildá "Publicado".', async () => {
    await api('/products/' + id, { method: 'DELETE' }); toast('Producto eliminado'); navTo('productos');
  }, 'Eliminar'));
}

// ── Stock y precios ──────────────────────────────────────
async function viewStock(q = '') {
  const d = await api('/stock?q=' + encodeURIComponent(q));
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Stock y precios</h1><div class="sub">Editá y salí del casillero: se guarda solo.</div></div></div>
    <div class="toolbar"><input id="sq" type="search" placeholder="Buscar producto o SKU" value="${esc(q)}"></div>
    <div class="tablewrap"><table><thead><tr><th>Producto</th><th>Variante</th><th class="r">Precio</th><th class="r">Promo</th><th class="r">Stock</th></tr></thead><tbody>
    ${d.rows.map((v) => `<tr><td>${esc(v.name)}${v.visible ? '' : ' <span class="small muted">(oculto)</span>'}</td><td class="small">${esc([v.color, v.size, v.other].filter(Boolean).join(' · ') || 'Única')}</td>
      <td class="r"><input class="inline-edit" type="number" min="0" data-v="${v.id}" data-k="price" value="${v.price}"></td>
      <td class="r"><input class="inline-edit" type="number" min="0" data-v="${v.id}" data-k="promo_price" value="${v.promo_price ?? ''}" placeholder="—"></td>
      <td class="r"><input class="inline-edit" type="number" min="0" data-v="${v.id}" data-k="stock" value="${v.stock ?? ''}" placeholder="∞" style="width:70px"></td></tr>`).join('')}
    </tbody></table></div>`;
  let t; $('#sq').oninput = (e) => { clearTimeout(t); t = setTimeout(() => viewStock(e.target.value).then(() => { const i = $('#sq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }), 350); };
  $('#view').onchange = async (e) => {
    const inp = e.target.closest('[data-v]'); if (!inp) return;
    try { await api('/variants/' + inp.dataset.v, { method: 'PATCH', body: { [inp.dataset.k]: inp.value } }); inp.classList.add('saved'); setTimeout(() => inp.classList.remove('saved'), 900); }
    catch (err) { toast(err.message, true); }
  };
}

// ── Categorías ───────────────────────────────────────────
async function viewCategories() {
  const cats = await api('/categories');
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Categorías</h1><div class="sub">El orden define cómo aparecen en la tienda.</div></div></div>
    <div class="card" style="margin-bottom:14px"><div class="toolbar" style="margin:0"><input id="cn" placeholder="Nueva categoría"><input id="cc" placeholder="Colección (opcional)" style="max-width:180px"><button class="btn primary" id="cadd">Agregar</button></div></div>
    <div class="tablewrap"><table><thead><tr><th>Orden</th><th>Nombre</th><th>Colección</th><th class="r">Productos</th><th>Visible</th><th></th></tr></thead><tbody>
    ${cats.map((c) => `<tr data-c="${c.id}"><td><input type="number" data-k="position" value="${c.position}" style="width:70px"></td><td><input data-k="name" value="${esc(c.name)}"></td>
      <td><input data-k="collection" value="${esc(c.collection)}" style="width:120px"></td><td class="r n">${c.products}</td><td><input type="checkbox" data-k="visible" ${c.visible ? 'checked' : ''} aria-label="Visible"></td>
      <td class="r"><button class="btn sm" data-csave>Guardar</button> <button class="btn sm danger" data-cdel>Borrar</button></td></tr>`).join('')}</tbody></table></div>`;
  $('#cadd').onclick = async () => { try { await api('/categories', { method: 'POST', body: { name: $('#cn').value, collection: $('#cc').value } }); toast('Categoría creada'); viewCategories(); } catch (e) { toast(e.message, true); } };
  $$('[data-csave]').forEach((b) => (b.onclick = async () => {
    const tr = b.closest('tr'); const g = (k) => tr.querySelector(`[data-k="${k}"]`);
    try { await api('/categories/' + tr.dataset.c, { method: 'PUT', body: { name: g('name').value, collection: g('collection').value, position: g('position').value, visible: g('visible').checked } }); toast('Categoría guardada'); } catch (e) { toast(e.message, true); }
  }));
  $$('[data-cdel]').forEach((b) => (b.onclick = () => confirmInline(b, 'Los productos quedan, solo se quita la categoría.', async () => { await api('/categories/' + b.closest('tr').dataset.c, { method: 'DELETE' }); toast('Categoría borrada'); viewCategories(); }, 'Borrar')));
}

// ── Clientes ─────────────────────────────────────────────
// Listados de clientas: segmentos según cuánto y cuándo compraron, búsqueda y descarga en planilla.
const custState = { seg: '', q: '', page: 1, sort: '' };
const SEG_TONE = { good: 's-delivered', warn: 's-pending_payment', bad: 's-low', muted: '' };
async function viewCustomers(arg) {
  if (typeof arg === 'string' && arg.startsWith('seg=')) { custState.seg = arg.slice(4); custState.page = 1; custState.q = ''; }
  const qs = new URLSearchParams({ seg: custState.seg, q: custState.q, page: custState.page, sort: custState.sort });
  const d = await api('/customers?' + qs);
  const S = d.segments, C = d.counts;
  const tabs = [['', 'Todas', d.all], ...Object.entries(S).map(([k, x]) => [k, x.label, C[k]]), ['acepta', 'Aceptan emails', C.acepta], ['baja', 'Dadas de baja', C.baja], ['cumple', 'Cumplen este mes', C.cumple]];
  const seg = S[custState.seg];
  const csv = '/api/admin/customers.csv?' + new URLSearchParams({ seg: custState.seg, q: custState.q });
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Clientes</h1><div class="sub">${num(d.total)} ${custState.seg ? 'en este listado' : 'personas compraron, se registraron o iniciaron una compra'}${seg ? ` · ${esc(seg.help)}` : ''}</div></div>
      <div class="actions"><a class="btn" href="${esc(csv)}">Descargar planilla</a><a class="btn" href="#analisis-clientas">Ver análisis</a></div></div>
    <div class="tabs">${tabs.map(([k, l, n]) => `<button class="${custState.seg === k ? 'on' : ''}" data-cseg="${k}" ${S[k] ? `title="${esc(S[k].help)}"` : ''}>${esc(l)}${n ? `<span class="c">${num(n)}</span>` : ''}</button>`).join('')}</div>
    <div class="toolbar"><input id="cq" type="search" placeholder="Buscar por nombre, email o teléfono" value="${esc(custState.q)}">
      <select id="csort" aria-label="Ordenar" style="width:auto"><option value="">Última compra</option><option value="gasto" ${custState.sort === 'gasto' ? 'selected' : ''}>Más compraron ($)</option><option value="compras" ${custState.sort === 'compras' ? 'selected' : ''}>Más pedidos</option><option value="nombre" ${custState.sort === 'nombre' ? 'selected' : ''}>Nombre</option></select></div>
    ${d.rows.length ? `<div class="tablewrap"><table><thead><tr><th>Nombre</th><th>Contacto</th><th>Segmento</th><th class="r">Compras</th><th class="r">Compró</th><th>Última compra</th></tr></thead><tbody>
    ${d.rows.map((c) => `<tr ${c.id ? `class="click" data-href="#cliente/${c.id}"` : ''}><td><b>${esc(c.name || '—')}</b>${c.optOut ? '<div class="small muted">no recibe emails de recordatorio</div>' : ''}${c.birthday ? `<div class="small muted">Cumple el ${bday(c.birthday)}</div>` : ''}</td><td class="small">${esc(c.email)}<div class="muted">${esc(c.phone)}</div></td>
      <td><span class="pill ${SEG_TONE[S[c.segment]?.tone] || ''}">${esc(c.label || '')}</span></td><td class="r n">${c.orders}</td><td class="r n">${fmt(c.spent)}</td><td class="small">${c.last_paid ? date(c.last_paid) : c.last_order ? `<span class="muted">sin pagar · ${date(c.last_order)}</span>` : ''}</td></tr>`).join('')}
    </tbody></table></div>
    ${d.total > d.per ? `<div class="actions" style="margin-top:12px;align-items:center"><span class="small muted">${(d.page - 1) * d.per + 1}–${Math.min(d.total, d.page * d.per)} de ${num(d.total)}</span>${d.page > 1 ? '<button class="btn" data-cpg="-1">Anteriores</button>' : ''}${d.page * d.per < d.total ? '<button class="btn" data-cpg="1">Siguientes</button>' : ''}</div>` : ''}`
    : '<div class="card empty">No hay clientas en este listado.</div>'}`;
  $$('[data-cseg]').forEach((b) => (b.onclick = () => { custState.seg = b.dataset.cseg; custState.page = 1; viewCustomers(); }));
  $$('[data-cpg]').forEach((b) => (b.onclick = () => { custState.page += Number(b.dataset.cpg); viewCustomers(); }));
  $('#csort').onchange = (e) => { custState.sort = e.target.value; custState.page = 1; viewCustomers(); };
  let t; $('#cq').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { custState.q = e.target.value; custState.page = 1; viewCustomers().then(() => { const i = $('#cq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 300); };
}
const bday = (b) => b.split('-').reverse().map(Number).join('/');
async function viewCustomer(id) {
  const [c, me] = await Promise.all([api('/customers/' + id), api('/me')]);
  $('#view').innerHTML = `
    <div class="page-head"><div><a class="small linkish" href="#clientes">← Clientes</a><h1 style="margin-top:8px">${esc(c.name)}</h1><div class="sub">Desde ${date(c.created_at)}</div></div></div>
    <div class="grid g3"><div class="tablewrap"><table><thead><tr><th>Pedido</th><th>Fecha</th><th>Estado</th><th class="r">Total</th></tr></thead><tbody>
      ${c.orders.map((o) => `<tr class="click" data-href="#pedido/${o.id}"><td><b>${esc(o.number)}</b></td><td class="small">${date(o.created_at)}</td><td>${pill(o.status)}</td><td class="r n">${fmt(o.total)}</td></tr>`).join('')}</tbody></table></div>
    <div class="grid" style="align-content:start"><div class="card"><h2>Contacto</h2><dl class="kv"><dt>Email</dt><dd>${esc(c.email)}</dd><dt>Teléfono</dt><dd>${esc(c.phone)}</dd><dt>DNI</dt><dd>${esc(c.dni)}</dd><dt>Cumpleaños</dt><dd>${c.birthday ? bday(c.birthday) : '<span class="muted">No lo cargó</span>'}</dd></dl></div>
    <div class="card"><h2>Cuenta en la tienda</h2><p style="margin:0 0 10px">${c.active ? '<span class="pill s-paid">Activa</span>' : '<span class="pill">Sin activar</span>'} <span class="small muted">${c.active ? `Ya eligió su clave${c.hasPhoto ? ' y guardó su foto' : ''}.` : 'Está creada con sus compras. Falta que elija su clave.'}</span></p>
      <div class="actions"><button class="btn sm" id="clink">${c.active ? 'Mandarle un link para cambiar la clave' : 'Mandarle el link para activarla'}</button>${me.role === 'admin' ? '<button class="btn sm" id="cpass">Cambiar la clave</button>' : ''}</div></div>
    ${c.tryons?.length ? `<div class="card"><h2>Probador virtual</h2><ul style="list-style:none;margin:0;padding:0;display:grid;gap:8px">${c.tryons.slice(0, 30).map((t) => `<li style="display:flex;gap:10px;align-items:center">${t.image ? `<img class="thumb" src="${esc(thumb(t.image))}" alt="">` : ''}<span><a class="linkish" href="#producto/${t.product_id}">${esc(t.product || 'Prenda borrada')}</a><span class="small muted" style="display:block">${date(t.at)}${t.added ? ' · la sumó a la bolsa' : ''}</span></span></li>`).join('')}</ul></div>` : ''}
    <div class="card"><h2>Notas</h2><textarea id="cnotes" rows="4" placeholder="Talles, preferencias, lo que sirva para atenderla mejor.">${esc(c.notes)}</textarea><div class="actions" style="margin-top:8px"><button class="btn sm" id="csave">Guardar</button></div></div></div></div>`;
  $('#csave').onclick = async () => { try { await api('/customers/' + id, { method: 'PUT', body: { notes: $('#cnotes').value } }); toast('Notas guardadas'); } catch (e) { toast(e.message, true); } };
  $('#clink').onclick = (e) => confirmInline(e.currentTarget, `Le llega un email a ${c.email}. El link dura 48 horas.`, async () => { try { await api(`/customers/${id}/access-link`, { method: 'POST' }); toast('Link enviado'); } catch (err) { toast(err.message, true); } }, 'Mandar');
  if ($('#cpass')) $('#cpass').onclick = (e) => passwordInline(e.currentTarget, `/customers/${id}/password`, () => viewCustomer(id));
}

// ── Cupones ──────────────────────────────────────────────
const KIND = { percent: '% de descuento', fixed: 'Monto fijo', free_shipping: 'Envío sin cargo' };
async function viewCoupons(editId = null) {
  const list = await api('/coupons');
  const c = list.find((x) => x.id === editId) || { code: '', kind: 'percent', value: 10, min_subtotal: 0, max_uses: '', starts_at: '', ends_at: '', active: 1 };
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Cupones</h1></div></div>
    <div class="grid g3">
      <div>${list.length ? `<div class="tablewrap"><table><thead><tr><th>Código</th><th>Descuento</th><th>Desde</th><th class="r">Usos</th><th>Vigencia</th><th></th></tr></thead><tbody>
        ${list.map((x) => `<tr><td><b>${esc(x.code)}</b> ${x.active ? '' : '<span class="pill s-cancelled">Pausado</span>'}</td><td>${x.kind === 'percent' ? x.value + '%' : x.kind === 'fixed' ? fmt(x.value) : 'Envío gratis'}</td>
          <td class="n">${x.min_subtotal ? fmt(x.min_subtotal) : '—'}</td><td class="r n">${x.uses}${x.max_uses ? ' / ' + x.max_uses : ''}</td><td class="small">${x.starts_at || '…'} → ${x.ends_at || '…'}</td>
          <td class="r"><button class="btn sm" data-edit="${x.id}">Editar</button> <button class="btn sm danger" data-cdel="${x.id}">Borrar</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">Todavía no hay cupones.</div>'}</div>
      <form class="card form" id="cform" novalidate><h2>${editId ? 'Editar cupón' : 'Nuevo cupón'}</h2>
        <label class="fl"><span>Código</span><input id="k-code" value="${esc(c.code)}" placeholder="SAMADHI10" style="text-transform:uppercase"></label>
        <label class="fl"><span>Tipo</span><select id="k-kind">${Object.entries(KIND).map(([k, l]) => `<option value="${k}" ${c.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <div class="row"><label class="fl"><span>Valor</span><input id="k-val" type="number" min="0" value="${c.value}"></label><label class="fl"><span>Compra mínima</span><input id="k-min" type="number" min="0" value="${c.min_subtotal}"></label></div>
        <div class="row"><label class="fl"><span>Desde</span><input id="k-from" type="date" value="${c.starts_at || ''}"></label><label class="fl"><span>Hasta</span><input id="k-to" type="date" value="${c.ends_at || ''}"></label></div>
        <label class="fl"><span>Usos máximos</span><input id="k-max" type="number" min="1" value="${c.max_uses ?? ''}" placeholder="Sin límite"></label>
        <label class="check"><input type="checkbox" id="k-act" ${c.active ? 'checked' : ''}> Activo</label>
        <p class="err" id="kerr"></p>
        <div class="actions"><button class="btn primary" type="submit">${editId ? 'Guardar cambios' : 'Crear cupón'}</button>${editId ? '<button class="btn" type="button" id="kcancel">Cancelar</button>' : ''}</div>
      </form>
    </div>`;
  $$('[data-edit]').forEach((b) => (b.onclick = () => viewCoupons(Number(b.dataset.edit))));
  $$('[data-cdel]').forEach((b) => (b.onclick = () => confirmInline(b, 'El cupón deja de funcionar.', async () => { await api('/coupons/' + b.dataset.cdel, { method: 'DELETE' }); toast('Cupón borrado'); viewCoupons(); }, 'Borrar')));
  $('#kcancel')?.addEventListener('click', () => viewCoupons());
  $('#cform').onsubmit = async (e) => {
    e.preventDefault();
    const body = { code: $('#k-code').value, kind: $('#k-kind').value, value: $('#k-val').value, min_subtotal: $('#k-min').value, max_uses: $('#k-max').value, starts_at: $('#k-from').value, ends_at: $('#k-to').value, active: $('#k-act').checked };
    try { await api(editId ? '/coupons/' + editId : '/coupons', { method: editId ? 'PUT' : 'POST', body }); toast('Cupón guardado'); viewCoupons(); } catch (err) { $('#kerr').textContent = err.message; }
  };
}

// ── Banners ──────────────────────────────────────────────
async function viewBanners(editId = null) {
  const list = await api('/banners');
  const b = list.find((x) => x.id === editId) || { eyebrow: '', title: '', subtitle: '', cta_label: 'Ver más', cta_link: '#tienda', image_url: '', video_url: '', tone: 'dark', active: 1 };
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Banners</h1><div class="sub">La portada muestra ahora el collage de la colección nueva. Estos banners quedan guardados y solo aparecen si no hay fotos para el collage.</div></div></div>
    <div class="grid g3">
      <div class="grid" style="align-content:start">${list.map((x, i) => `<div class="card" style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
        <img class="banner-prev" src="${esc(thumb(x.image_url))}" alt="">
        <div style="flex:1;min-width:160px"><div class="small muted">${String(i + 1).padStart(2, '0')} · ${esc(x.eyebrow)}</div><div style="font-family:var(--display);font-size:24px">${esc(x.title)}</div><div class="small muted">${esc(x.subtitle)}</div>${x.active ? '' : '<span class="pill s-cancelled">Pausado</span>'}</div>
        <div class="actions"><button class="btn sm" data-up="${i}" ${i ? '' : 'disabled'} aria-label="Subir">↑</button><button class="btn sm" data-down="${i}" ${i < list.length - 1 ? '' : 'disabled'} aria-label="Bajar">↓</button><button class="btn sm" data-edit="${x.id}">Editar</button><button class="btn sm danger" data-bdel="${x.id}">Borrar</button></div></div>`).join('') || '<div class="card empty">Sin banners. La portada arranca directo en la tienda.</div>'}</div>
      <form class="card form" id="bform" novalidate><h2>${editId ? 'Editar banner' : 'Nuevo banner'}</h2>
        <label class="fl"><span>Antetítulo</span><input id="b-eye" value="${esc(b.eyebrow)}" placeholder="Colección SS'27"></label>
        <label class="fl"><span>Título</span><input id="b-title" value="${esc(b.title)}"></label>
        <label class="fl"><span>Bajada</span><input id="b-sub" value="${esc(b.subtitle)}"></label>
        <div class="row"><label class="fl"><span>Botón</span><input id="b-cta" value="${esc(b.cta_label)}"></label><label class="fl"><span>Lleva a</span><input id="b-link" value="${esc(b.cta_link)}" placeholder="#c/vestidos"></label></div>
        <p class="hint">Para abrir una categoría usá <code>#c/</code> y su nombre (por ejemplo <code>#c/denim</code>). Para un producto, <code>#p/</code> y su dirección.</p>
        <label class="fl"><span>Foto (link)</span><input id="b-img" value="${esc(b.image_url)}"></label>
        <label class="fl"><span>Video (link .mp4, opcional · la foto queda de portada mientras carga)</span><input id="b-vid" value="${esc(b.video_url || '')}" placeholder="/media/hero.mp4"></label>
        <label class="btn sm" style="justify-self:start">Subir foto<input id="b-file" type="file" accept="image/jpeg,image/png,image/webp" hidden></label>
        <label class="fl"><span>Texto sobre la foto</span><select id="b-tone"><option value="dark" ${b.tone !== 'light' ? 'selected' : ''}>Claro sobre foto oscura</option><option value="light" ${b.tone === 'light' ? 'selected' : ''}>Oscuro sobre foto clara</option></select></label>
        <label class="check"><input type="checkbox" id="b-act" ${b.active ? 'checked' : ''}> Activo</label>
        <p class="err" id="berr"></p>
        <div class="actions"><button class="btn primary" type="submit">${editId ? 'Guardar cambios' : 'Crear banner'}</button>${editId ? '<button class="btn" type="button" id="bcancel">Cancelar</button>' : ''}</div>
      </form>
    </div>`;
  const order = async (from, to) => { const ids = list.map((x) => x.id); [ids[from], ids[to]] = [ids[to], ids[from]]; await api('/banners/order', { method: 'POST', body: { ids } }); viewBanners(editId); };
  $$('[data-up]').forEach((x) => (x.onclick = () => order(Number(x.dataset.up), Number(x.dataset.up) - 1)));
  $$('[data-down]').forEach((x) => (x.onclick = () => order(Number(x.dataset.down), Number(x.dataset.down) + 1)));
  $$('[data-edit]').forEach((x) => (x.onclick = () => viewBanners(Number(x.dataset.edit))));
  $$('[data-bdel]').forEach((x) => (x.onclick = () => confirmInline(x, 'El banner se quita de la portada.', async () => { await api('/banners/' + x.dataset.bdel, { method: 'DELETE' }); toast('Banner borrado'); viewBanners(); }, 'Borrar')));
  $('#bcancel')?.addEventListener('click', () => viewBanners());
  $('#b-file').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { const r = await api('/uploads', { method: 'POST', raw: f, type: f.type }); $('#b-img').value = r.url; toast('Foto subida'); } catch (err) { toast(err.message, true); } };
  $('#bform').onsubmit = async (e) => {
    e.preventDefault();
    const body = { eyebrow: $('#b-eye').value, title: $('#b-title').value, subtitle: $('#b-sub').value, cta_label: $('#b-cta').value, cta_link: $('#b-link').value, image_url: $('#b-img').value, video_url: $('#b-vid').value, tone: $('#b-tone').value, active: $('#b-act').checked };
    try { await api(editId ? '/banners/' + editId : '/banners', { method: editId ? 'PUT' : 'POST', body }); toast('Banner guardado'); viewBanners(); } catch (err) { $('#berr').textContent = err.message; }
  };
}

// ── Importar ─────────────────────────────────────────────
/** Lee un CSV de Tiendanube (separado por ";", a veces en Latin-1): devuelve los encabezados normalizados y las filas. */
function tnCsvRows(buf) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
  text = text.replace(/^\uFEFF/, '');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ';') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const norm = (h) => String(h || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const head = (rows.shift() || []).map(norm);
  const col = (...names) => head.findIndex((h) => names.includes(h));
  return { head, rows: rows.filter((r) => r.some((c) => String(c).trim())), col, norm };
}
const tnDate = (s) => { const m = String(s || '').match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/); return m ? `${m[3]}-${m[2]}-${m[1]}T${m[4] || '12'}:${m[5] || '00'}:${m[6] || '00'}-03:00` : undefined; };

/** Clientas: el archivo de Clientes → Exportar. */
function tnCustomersCsv({ rows, col, norm }) {
  const ix = { name: col('nombre y apellido', 'nombre'), email: col('e-mail', 'email'), phone: col('telefono'), date: col('fecha'), mkt: col('marketing') };
  return rows.filter((r) => String(r[ix.email] || '').includes('@')).map((r) => {
    const mk = ix.mkt >= 0 ? norm(r[ix.mkt] || '') : '';
    return {
      email: r[ix.email].trim(), name: ix.name >= 0 ? (r[ix.name] || '').trim() : '', phone: ix.phone >= 0 ? (r[ix.phone] || '').trim() : '',
      created_at: ix.date >= 0 ? tnDate(r[ix.date]) : undefined,
      ...(mk === 'suscripto' ? { accepts_marketing: true } : mk === 'desuscripto' ? { accepts_marketing: false } : {}),
    };
  });
}

/** Ventas: el archivo de Ventas → Exportar. Una fila por prenda; los datos de la venta vienen en su primera fila. */
function tnOrdersCsv({ rows, col, norm }) {
  const c = (n) => col(n);
  const ix = {
    num: c('numero de orden'), email: c('email'), date: c('fecha'), st: c('estado de la orden'), pay: c('estado del pago'), ful: c('estado del envio'),
    sub: c('subtotal de productos'), ship: c('costo de envio'), total: c('total'), name: c('nombre del comprador'), dni: c('dni / cuit'), phone: c('telefono'),
    calle: c('direccion'), nro: c('numero'), piso: c('piso'), loc: c('localidad'), city: c('ciudad'), cp: c('codigo postal'), prov: c('provincia o estado'),
    medio: c('medio de envio'), gw: c('medio de pago'), cupon: c('cupon de descuento'), notes: c('notas del comprador'), cuotas: c('cantidad de cuotas'),
    pname: c('nombre del producto'), pprice: c('precio del producto'), pqty: c('cantidad del producto'),
  };
  const v = (r, k) => (ix[k] >= 0 ? String(r[ix[k]] ?? '').trim() : '');
  const ST = { abierta: 'open', cerrada: 'closed', cancelada: 'cancelled', archivada: 'archived' };
  const PAY = { recibido: 'paid', pagado: 'paid', pendiente: 'pending', autorizado: 'authorized', 'parcialmente reembolsado': 'partially_refunded', reembolsado: 'refunded', rechazado: 'voided', cancelado: 'voided', anulado: 'voided' };
  const FUL = { entregado: 'delivered', enviado: 'shipped', despachado: 'shipped' };
  const byNum = new Map();
  for (const r of rows) {
    const num = v(r, 'num').replace(/^#/, '');
    if (!num) continue;
    let o = byNum.get(num);
    if (!o) { o = { number: num, products: [] }; byNum.set(num, o); }
    if (v(r, 'date') && !o.created_at) {
      const medio = v(r, 'medio'), pickup = /retir|samadhi style/i.test(medio);
      Object.assign(o, {
        created_at: tnDate(v(r, 'date')), status: ST[norm(v(r, 'st'))] || 'open',
        payment: { status: PAY[norm(v(r, 'pay'))] || 'pending', gateway: /mercado/i.test(v(r, 'gw')) ? 'mercado-pago' : /transfer|deposito/i.test(norm(v(r, 'gw'))) ? 'offline' : v(r, 'gw'), installments: Number(v(r, 'cuotas')) || 1 },
        fulfillment: { status: FUL[norm(v(r, 'ful'))] || 'unpacked', preference: { type: pickup ? 'pickup' : 'delivery', option: medio, shipping_cost: Number(v(r, 'ship')) || 0,
          delivery_address: { street: v(r, 'calle'), number: v(r, 'nro'), floor: v(r, 'piso'), locality: v(r, 'loc') || v(r, 'city'), city: v(r, 'city'), zipcode: v(r, 'cp'), province: v(r, 'prov') } } },
        subtotal: Number(v(r, 'sub')) || 0, total: Number(v(r, 'total')) || 0,
        consumer: { email: v(r, 'email'), first_name: v(r, 'name'), phone_number: v(r, 'phone'), id_document: v(r, 'dni') },
        discounts: v(r, 'cupon') ? { coupon: { codes: [v(r, 'cupon')] } } : undefined, remarks: v(r, 'notes'),
      });
    }
    if (v(r, 'pname')) o.products.push({ title: v(r, 'pname'), unit_price: Number(v(r, 'pprice')) || 0, quantity: Number(v(r, 'pqty')) || 1 });
  }
  return [...byNum.values()].filter((o) => o.created_at);
}

/** El archivo que exporta Tiendanube: clientas o ventas, según sus columnas. */
function tnFileData(buf) {
  const csv = tnCsvRows(buf);
  if (csv.col('numero de orden') >= 0) return { customers: [], orders: tnOrdersCsv(csv), kind: 'ventas' };
  if (csv.col('e-mail', 'email') >= 0) return { customers: tnCustomersCsv(csv), orders: [], kind: 'clientas' };
  throw new Error('Ese archivo no parece una exportación de clientas o de ventas de Tiendanube.');
}
function viewImport() {
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Importar</h1><div class="sub">Productos, clientas y ventas de Tiendanube.</div></div></div>
    <div class="card form" style="max-width:640px">
      <p>En Tiendanube entrá a <b>Productos → Exportar productos</b> y subí acá el archivo CSV. Se actualizan nombres, precios, promociones y stock por variante; los productos nuevos se agregan. Las fotos que ya cargaste en este panel no se tocan.</p>
      <label class="fl"><span>Archivo CSV</span><input id="csv" type="file" accept=".csv,text/csv"></label>
      <div class="actions"><button class="btn primary" id="imp">Importar</button></div>
      <div id="impres"></div>
    </div>
    <div class="card form" style="max-width:640px;margin-top:18px"><h2>Clientas y ventas de Tiendanube</h2>
      <p>Pegá acá los datos de clientas y ventas leídos del administrador de Tiendanube. Se puede repetir: las clientas se cruzan por email y las ventas por número (quedan como TN-1053). Las ventas importadas no mandan emails, no tocan el stock y no se cancelan solas.</p>
      <div id="tnsum" class="small muted"></div>
      <label class="fl"><span>Archivo de clientas o de ventas de Tiendanube (CSV)</span><input id="tncsv" type="file" accept=".csv,text/csv"></label>
      <div class="small muted" style="margin:-4px 0 8px">Es el archivo de <b>Clientes → Exportar</b> o de <b>Ventas → Exportar</b> que Tiendanube manda por mail. Subí primero el de clientas. Si no, pegá los datos abajo.</div>
      <label class="fl"><span>Datos</span><textarea id="tnjson" rows="6" placeholder='{"customers":[…],"orders":[…]}'></textarea></label>
      <div class="actions"><button class="btn primary" id="tnimp">Importar clientas y ventas</button></div>
      <div id="tnres"></div>
    </div>`;
  const tnSum = async () => {
    try {
      const r = await api('/import/tiendanube-ventas');
      $('#tnsum').textContent = r.orders.n ? `Ya importadas: ${r.orders.n} ventas (del ${String(r.orders.desde).slice(0, 10)} al ${String(r.orders.hasta).slice(0, 10)}) y ${r.customers} clientas.` : 'Todavía no se importaron ventas de Tiendanube.';
    } catch {}
  };
  tnSum();
  $('#tnimp').onclick = async (e) => {
    let data;
    const f = $('#tncsv').files?.[0];
    if (f) {
      try { data = tnFileData(await f.arrayBuffer()); } catch (err) { return toast(err.message, true); }
      if (!data.customers.length && !data.orders.length) return toast(`El archivo no tiene ${data.kind} para importar.`, true);
    } else {
      try { data = JSON.parse($('#tnjson').value); } catch { return toast('Elegí el archivo de clientas o pegá los datos.', true); }
    }
    e.target.disabled = true;
    // Se manda en tandas para que cada pedido al servidor termine rápido.
    const cust = data.customers || [], ords = data.orders || [], N = 80;
    const batches = [];
    for (let i = 0; i < cust.length; i += N * 2) batches.push({ customers: cust.slice(i, i + N * 2), orders: [] });
    for (let i = 0; i < ords.length; i += N) batches.push({ customers: [], orders: ords.slice(i, i + N) });
    const tot = { customers: 0, customersNew: 0, orders: 0, ordersNew: 0, ordersUpdated: 0, skipped: 0 };
    try {
      for (const [k, b] of batches.entries()) {
        e.target.textContent = `Importando… ${k + 1} de ${batches.length}`;
        const r = await api('/import/tiendanube-ventas', { method: 'POST', body: b });
        for (const key of Object.keys(tot)) tot[key] += r[key] || 0;
      }
      $('#tnres').innerHTML = `<div class="notice ok">Listo: ${tot.customers} clientas leídas (${tot.customersNew} nuevas) y ${tot.orders} ventas (${tot.ordersNew} nuevas, ${tot.ordersUpdated} actualizadas)${tot.skipped ? `, ${tot.skipped} sin datos suficientes` : ''}.</div>`;
      $('#tnjson').value = ''; $('#tncsv').value = '';
      tnSum();
    } catch (err) { $('#tnres').innerHTML = `<div class="notice">${esc(err.message)} (se cortó en la tanda ${e.target.textContent.replace(/\D+/, '')}; se puede volver a importar, no duplica)</div>`; }
    e.target.disabled = false; e.target.textContent = 'Importar clientas y ventas';
  };
  $('#imp').onclick = async (e) => {
    const f = $('#csv').files[0];
    if (!f) return toast('Elegí el archivo CSV.', true);
    e.target.disabled = true; e.target.textContent = 'Importando…';
    try {
      const r = await api('/import', { method: 'POST', raw: f, type: 'text/csv' });
      $('#impres').innerHTML = `<div class="notice ok">Listo: ${r.products} productos (${r.created} nuevos, ${r.updated} actualizados, ${r.hidden} ocultos) y ${r.variants} variantes.</div>`;
    } catch (err) { $('#impres').innerHTML = `<div class="notice">${esc(err.message)}</div>`; }
    e.target.disabled = false; e.target.textContent = 'Importar';
  };
}

// ── Configuración ────────────────────────────────────────
async function viewSettings(part = 'tienda') {
  const s = await api('/settings');
  const I = s.integrations, st = s.store, sh = s.shipping, ck = s.checkout, pm = s.payments;
  const stat = (v, okWord = 'conectado') => (v === okWord || v === true ? `<span class="pill s-delivered">${v === true ? 'listo' : v}</span>` : `<span class="pill s-pending_payment">${v === false ? 'falta' : v}</span>`);
  const K = I.mpKeys, C = I.correo;
  const keyField = (id, label, k, help) => `<label class="fl"><span>${label}</span><input type="password" id="${id}" autocomplete="new-password" spellcheck="false" placeholder="${k.set ? `Cargada · termina en ${esc(k.last4)}` : 'Pegala acá'}"><span class="help">${k.unreadable ? 'La clave guardada ya no se puede leer: pegala de nuevo. ' : ''}${help}</span></label>`;
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>${{ tienda: 'Datos de la tienda', envios: 'Envíos', pagos: 'Pagos' }[part]}</h1><div class="sub">${{ tienda: 'Nombre, contacto, checkout y estado técnico.', envios: 'Formas de entrega, Correo Argentino y remitente.', pagos: 'Mercado Pago, transferencia y avisos de pago.' }[part]}</div></div><div class="actions"><button class="btn primary" id="saveSet">Guardar cambios</button></div></div>
    <div class="grid g2" id="setGrid">
      <div class="card form" data-part="tienda"><h2>Tienda</h2>
        <label class="fl"><span>Nombre</span><input data-s="store.name" value="${esc(st.name)}"></label>
        <label class="fl"><span>Frase</span><input data-s="store.tagline" value="${esc(st.tagline)}"></label>
        <label class="fl"><span>Barra de anuncios</span><input data-s="store.announcement" value="${esc(st.announcement)}"></label>
        <div class="row"><label class="fl"><span>Instagram</span><input data-s="store.instagram" value="${esc(st.instagram)}"></label><label class="fl"><span>WhatsApp</span><input data-s="store.whatsapp" value="${esc(st.whatsapp)}"></label></div>
        <label class="fl"><span>Email de contacto</span><input data-s="store.email" value="${esc(st.email)}"></label>
        <label class="fl"><span>Web del spa (botón "Spa")</span><input data-s="store.spaUrl" type="url" value="${esc(st.spaUrl || '')}" placeholder="https://www.casasamadhi.online/"><span class="help">Casa Samadhi · Café &amp; Spa. Vacío = sin botón.</span></label>
      </div>
      <div class="card form" data-part="pagos"><h2>Mercado Pago</h2>
        <dl class="kv"><dt>Cobros</dt><dd>${stat(I.mercadopago)}${I.mercadopago === 'prueba' ? '<div class="small muted">Pegá abajo el Access Token de producción para cobrar de verdad.</div>' : K.account ? `<div class="small muted">Los cobros entran en la cuenta <b>${esc(K.account)}</b>.</div>` : ''}</dd>
          <dt>Aviso de pagos</dt><dd>${stat(I.webhookSecret)}<div class="small muted">En Mercado Pago → Tus integraciones → Webhooks, pegá esta dirección y elegí el evento “Pagos”:</div>
            <div class="copyrow" style="margin-top:6px"><input readonly value="${esc(I.webhookUrl)}" id="wh"><button class="btn sm" id="copyWh">Copiar</button></div></dd></dl>
        ${keyField('mpToken', 'Access Token', K.accessToken, 'En Mercado Pago → Tus integraciones → tu aplicación → Credenciales → Producción.')}
        ${keyField('mpSecret', 'Clave secreta del aviso de pagos', K.webhookSecret, 'Aparece en Webhooks después de guardar la dirección de arriba.')}
        <p class="small muted" style="margin:0">Se guardan cifradas y no se vuelven a mostrar. Para cambiar una, pegá la nueva y tocá Guardar cambios.${K.savedAt ? ` Último cambio: ${date(K.savedAt)} (${esc(K.savedBy)}).` : ''}</p>
        ${[K.accessToken, K.webhookSecret].some((k) => k.from === 'panel' || k.unreadable) ? '<div><button class="btn sm" id="clearMp">Quitar las claves</button></div>' : ''}
        <div class="notice" id="mpErr" hidden></div>
      </div>
      <div class="card form" data-part="envios"><h2>Correo Argentino</h2>
        <dl class="kv"><dt>Tarifas</dt><dd>${C.connected ? '<span class="pill s-delivered">en vivo</span><div class="small muted">Se consultan en MiCorreo con cada código postal.</div>' : `<span class="pill s-paid">lista de precios</span><div class="small muted">Paq.ar Clásico, precios desde el ${C.tarifasDesde.split('-').reverse().join('/')}. Con las claves de abajo se consultan en vivo.</div>`}
            <div class="copyrow" style="margin-top:6px"><input id="tcp" placeholder="CP" value="1425" inputmode="numeric" maxlength="4" style="max-width:90px"><button class="btn sm" id="testCorreo">Probar</button></div><div class="small" id="testRes" role="status"></div></dd></dl>
        ${C.connected ? '' : `<label class="fl"><span>Ajuste de la lista (%)</span><input type="number" step="0.1" min="-50" max="300" data-s="shipping.correoAjuste" value="${sh.correoAjuste}"><span class="help">Cuando Correo Argentino aumente, poné acá el porcentaje. 0 = precio de lista.</span></label>`}
        <h2 style="margin-top:8px">Claves de MiCorreo</h2>
        <p class="small muted" style="margin:0">El usuario y la contraseña de la API los da Correo Argentino a pedido. No son los mismos con los que entrás a la web.</p>
        <div class="row"><label class="fl"><span>Usuario de la API</span><input id="caUser" autocomplete="off" spellcheck="false" value="${esc(C.apiUser)}"></label>
          <label class="fl"><span>Contraseña de la API</span><input type="password" id="caPass" autocomplete="new-password" placeholder="${C.connected ? 'Cargada' : ''}"></label></div>
        <label class="fl"><span>Número de cliente de MiCorreo</span><input id="caCustomer" inputmode="numeric" autocomplete="off" value="${esc(C.customerId)}"><span class="help">Si no lo sabés, dejalo vacío y completá los dos campos de abajo: se usan una sola vez para buscarlo y no se guardan.</span></label>
        <div class="row"><label class="fl"><span>Email de MiCorreo</span><input id="caEmail" type="email" autocomplete="off"></label><label class="fl"><span>Contraseña de MiCorreo</span><input type="password" id="caWebPass" autocomplete="new-password"></label></div>
        ${C.unreadable ? '<div class="notice">La contraseña guardada ya no se puede leer: cargala de nuevo.</div>' : ''}
        ${C.savedAt ? `<p class="small muted" style="margin:0">Se guarda cifrada. Último cambio: ${date(C.savedAt)} (${esc(C.savedBy)}).</p><div><button class="btn sm" id="clearCorreo">Quitar las claves</button></div>` : ''}
        <div class="notice" id="caErr" hidden></div>
      </div>
      <div class="card form" data-part="tienda"><h2>Estado técnico</h2>
        <dl class="kv"><dt>Envío de emails</dt><dd>${stat(I.email)}</dd>
          <dt>Sesiones</dt><dd>${stat(I.sessionSecret)}${I.sessionSecret ? '' : '<div class="small muted">Completá SESSION_SECRET para no tener que volver a entrar en cada reinicio.</div>'}</dd>
          <dt>Medición</dt><dd><a class="linkish" href="#medicion">Google Analytics y Tag Manager →</a></dd></dl>
      </div>
      <div class="card form" data-part="envios"><h2>Envíos</h2>
        <label class="check"><input type="checkbox" data-s="shipping.correoDomicilio" ${sh.correoDomicilio ? 'checked' : ''}> Correo Argentino a domicilio</label>
        <label class="check"><input type="checkbox" data-s="shipping.correoSucursal" ${sh.correoSucursal ? 'checked' : ''}> Correo Argentino a sucursal</label>${C.connected ? '' : '<span class="help small muted">La opción a sucursal aparece en la tienda cuando están cargadas las claves de MiCorreo, que traen la lista de sucursales.</span>'}
        <label class="check"><input type="checkbox" data-s="shipping.pickupEnabled" ${sh.pickupEnabled ? 'checked' : ''}> Retiro en el local</label>
        <div class="row"><label class="fl"><span>Dirección de retiro</span><input data-s="shipping.pickupAddress" value="${esc(sh.pickupAddress)}"></label><label class="fl"><span>Horario</span><input data-s="shipping.pickupHours" value="${esc(sh.pickupHours)}"></label></div>
        <div class="row"><label class="fl"><span>Envío sin cargo desde ($)</span><input type="number" min="0" data-s="shipping.freeShippingFrom" value="${sh.freeShippingFrom}"><span class="help">0 = nunca</span></label>
          <label class="fl"><span>Recargo por embalaje ($)</span><input type="number" min="0" data-s="shipping.extraHandling" value="${sh.extraHandling}"></label></div>
      </div>
      <div class="card form" data-part="envios"><h2>Remitente</h2><p class="small muted" style="margin:0">Sale impreso en el rótulo.</p>
        <div class="row"><label class="fl"><span>Calle</span><input data-s="shipping.origin.calle" value="${esc(sh.origin.calle)}"></label><label class="fl"><span>Altura</span><input data-s="shipping.origin.numero" value="${esc(sh.origin.numero)}"></label></div>
        <div class="row"><label class="fl"><span>Código postal</span><input data-s="shipping.origin.codigoPostal" value="${esc(sh.origin.codigoPostal)}"></label><label class="fl"><span>Localidad</span><input data-s="shipping.origin.localidad" value="${esc(sh.origin.localidad)}"></label></div>
        <div class="row"><label class="fl"><span>Remitente</span><input data-s="shipping.sender.nombreCompleto" value="${esc(sh.sender.nombreCompleto)}"></label><label class="fl"><span>CUIT</span><input data-s="shipping.sender.documentoNumero" value="${esc(sh.sender.documentoNumero)}"></label></div>
        <div class="row"><label class="fl"><span>Email remitente</span><input data-s="shipping.sender.email" value="${esc(sh.sender.email)}"></label><label class="fl"><span>Teléfono</span><input data-s="shipping.sender.telefono" value="${esc(sh.sender.telefono)}"></label></div>
      </div>
      <div class="card form" data-part="pagos"><h2>Transferencia y cuotas</h2>
        <label class="fl"><span>Cuotas máximas con Mercado Pago</span><input type="number" min="1" max="12" data-s="payments.installments" value="${pm.installments}"><span class="help">Que sean sin interés lo activás en tu cuenta de Mercado Pago (Promociones → Cuotas sin interés).</span></label>
        <label class="check"><input type="checkbox" data-s="payments.interestFree" ${pm.interestFree !== false ? 'checked' : ''}> Mostrar "sin interés" en la tienda</label>
        <div><button class="btn sm" type="button" id="mpCuotas">Comprobar en Mercado Pago</button><div class="small" id="mpCuotasRes" role="status" style="margin-top:6px"></div></div>
        <label class="check"><input type="checkbox" data-s="payments.transferEnabled" ${pm.transferEnabled ? 'checked' : ''}> Aceptar transferencia bancaria</label>
        <div class="row"><label class="fl"><span>Descuento por transferencia (%)</span><input type="number" min="0" max="50" data-s="payments.transferDiscount" value="${pm.transferDiscount}"></label>
          <label class="fl"><span>Horas para transferir</span><input type="number" min="1" data-s="payments.transferHours" value="${pm.transferHours}"></label></div>
        <h2 style="margin-top:8px">Datos para transferir</h2><p class="small muted" style="margin:0">Los ve la clienta al confirmar la compra, junto al botón para subir el comprobante.</p>
        <div class="row"><label class="fl"><span>Titular</span><input data-s="payments.bankHolder" value="${esc(pm.bankHolder)}"></label><label class="fl"><span>Banco</span><input data-s="payments.bankName" value="${esc(pm.bankName)}"></label></div>
        <div class="row"><label class="fl"><span>CBU / CVU</span><input data-s="payments.bankCbu" value="${esc(pm.bankCbu)}" inputmode="numeric"></label><label class="fl"><span>Alias</span><input data-s="payments.bankAlias" value="${esc(pm.bankAlias)}"></label></div>
        ${pm.transferEnabled && !(pm.bankCbu || pm.bankAlias) ? '<div class="notice">Cargá el CBU o el alias: es lo que ve la clienta después de comprar con transferencia.</div>' : ''}
      </div>
      <div class="card form" data-part="tienda"><h2>Checkout</h2>
        <label class="check"><input type="checkbox" data-s="checkout.requireDni" ${ck.requireDni ? 'checked' : ''}> Pedir DNI (sale en el rótulo del envío)</label>
        <div class="row"><label class="fl"><span>Prefijo de pedido</span><input data-s="checkout.orderPrefix" value="${esc(ck.orderPrefix)}"></label><label class="fl"><span>Próximo número</span><input type="number" data-s="checkout.nextOrderNumber" value="${ck.nextOrderNumber}"></label></div>
      </div>
      <div class="card" data-part="pagos"><h2>Últimos avisos de Mercado Pago</h2><div id="whlog" class="small muted">Cargando…</div></div>
    </div>`;
  $$('#setGrid [data-part]').forEach((c) => { if (c.dataset.part !== part) c.outerHTML = ''; });
  const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = fn; };
  on('#copyWh', async () => { try { await navigator.clipboard.writeText($('#wh').value); toast('Dirección copiada'); } catch { $('#wh').select(); } });
  on('#testCorreo', async (e) => { e.target.disabled = true; try { const r = await api('/integrations/correo/test', { method: 'POST', body: { cp: $('#tcp').value } }); $('#testRes').textContent = `Una prenda: ${fmt(r.domicilio)} a domicilio${r.sucursal ? `, ${fmt(r.sucursal)} a sucursal` : ''} (${r.source === 'micorreo' ? 'en vivo' : 'lista de precios'})`; } catch (err) { $('#testRes').textContent = err.message; } e.target.disabled = false; });
  on('#mpCuotas', async (e) => {
    e.target.disabled = true;
    try {
      const r = await api('/integrations/mercadopago/cuotas');
      $('#mpCuotasRes').textContent = r.cards.map((c) => `${c.card === 'visa' ? 'Visa' : 'Mastercard'}: ${c.free.length ? `${r.installments} cuotas sin interés en ${c.free.length} de ${c.issuers} bancos` : `${r.installments} cuotas con interés`}`).join(' · ');
    } catch (err) { $('#mpCuotasRes').textContent = err.message; }
    e.target.disabled = false;
  });
  on('#clearCorreo', async () => {
    if (!confirm('¿Quitar las claves de MiCorreo? La tienda vuelve a cotizar con la lista de precios.')) return;
    try { await api('/integrations/correo', { method: 'DELETE' }); toast('Claves quitadas'); viewSettings(part); } catch (err) { toast(err.message, true); }
  });
  on('#clearMp', async () => {
    if (!confirm('¿Quitar las claves de Mercado Pago? La tienda deja de cobrar hasta que cargues otras.')) return;
    try { await api('/integrations/mercadopago', { method: 'DELETE' }); toast('Claves quitadas'); viewSettings(part); } catch (err) { toast(err.message, true); }
  });
  $('#saveSet').onclick = async (e) => {
    const out = {};
    $$('[data-s]').forEach((inp) => {
      const path = inp.dataset.s.split('.');
      let o = out;
      path.slice(0, -1).forEach((k) => (o = o[k] ||= {}));
      o[path.at(-1)] = inp.type === 'checkbox' ? inp.checked : inp.type === 'number' ? Number(inp.value || 0) : inp.value;
    });
    if (out.shipping) {
      out.shipping.origin = { ...sh.origin, ...out.shipping.origin };
      out.shipping.sender = { ...sh.sender, ...out.shipping.sender };
    }
    e.target.disabled = true;
    try { await api('/settings', { method: 'PUT', body: out });
      const keys = { accessToken: $('#mpToken')?.value.trim(), webhookSecret: $('#mpSecret')?.value.trim() };
      if (keys.accessToken || keys.webhookSecret) {
        $('#mpErr').hidden = true;
        try { await api('/integrations/mercadopago', { method: 'PUT', body: keys }); } catch (err) { $('#mpErr').textContent = err.message; $('#mpErr').hidden = false; throw err; }
        toast('Claves de Mercado Pago guardadas');
        return viewSettings(part);
      }
      const ca = { apiUser: $('#caUser')?.value.trim(), apiPassword: $('#caPass')?.value.trim(), customerId: $('#caCustomer')?.value.trim(), email: $('#caEmail')?.value.trim(), password: $('#caWebPass')?.value };
      if (ca.apiPassword || (ca.apiUser || '') !== (C.apiUser || '') || (ca.customerId || '') !== (C.customerId || '') || ca.password) {
        $('#caErr').hidden = true;
        try { await api('/integrations/correo', { method: 'PUT', body: ca }); } catch (err) { $('#caErr').textContent = err.message; $('#caErr').hidden = false; throw err; }
        toast('Claves de MiCorreo guardadas');
        return viewSettings(part);
      }
      toast('Configuración guardada');
    } catch (err) { toast(err.message, true); }
    e.target.disabled = false;
  };
  if ($('#whlog')) api('/webhooks').then((rows) => { $('#whlog').innerHTML = rows.length ? `<table>${rows.slice(0, 12).map((r) => `<tr><td>${date(r.at)}</td><td>${esc(r.result)}</td></tr>`).join('')}</table>` : 'Todavía no llegó ningún aviso.'; }).catch(() => {});
}

// ── Usuarios ─────────────────────────────────────────────
async function viewUsers() {
  const [{ users, roles }, me] = await Promise.all([api('/users'), api('/me')]);
  const roleOpts = (sel) => Object.entries(roles).map(([k, l]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${l}</option>`).join('');
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Usuarios del panel</h1><div class="sub">El gerente de tienda maneja pedidos, productos, stock, clientes, cupones y banners. Configuración, importación, devoluciones y usuarios quedan para administración.</div></div></div>
    <div class="grid g2">
      <div class="tablewrap"><table><thead><tr><th>Nombre</th><th>Rol</th><th></th></tr></thead><tbody>
        ${users.map((u) => `<tr><td><b>${esc(u.name)}</b><div class="small muted" style="overflow-wrap:anywhere">${esc(u.email)}</div></td>
          <td>${u.id === me.id ? `<span class="pill s-paid">${esc(roles[u.role])}</span>` : `<select data-urole="${u.id}" aria-label="Rol de ${esc(u.name)}" style="width:auto">${roleOpts(u.role)}</select>`}</td>
          <td class="r">${u.id === me.id ? '<span class="small muted">Vos</span>' : `<div style="display:grid;gap:6px;justify-items:end"><button class="btn sm" data-upass="${u.id}">Cambiar clave</button><button class="btn sm danger" data-udel="${u.id}">Quitar acceso</button></div>`}</td></tr>`).join('')}</tbody></table></div>
      <div class="grid" style="align-content:start">
        <form class="card form" id="uform" novalidate><h2>Dar acceso</h2>
          <label class="fl"><span>Nombre</span><input id="u-name"></label><label class="fl"><span>Email</span><input id="u-email" type="email"></label>
          <label class="fl"><span>Rol</span><select id="u-role">${roleOpts('manager')}</select></label>
          <label class="fl"><span>Contraseña inicial</span><input id="u-pass" type="password" autocomplete="new-password"><span class="help">Al menos 10 caracteres.</span></label>
          <p class="err" id="uerr"></p><div class="actions"><button class="btn primary" type="submit">Dar acceso</button></div></form>
        <form class="card form" id="pform" novalidate><h2>Cambiar mi contraseña</h2>
          <label class="fl"><span>Contraseña actual</span><input id="p-cur" type="password" autocomplete="current-password"></label>
          <label class="fl"><span>Nueva contraseña</span><input id="p-new" type="password" autocomplete="new-password"></label>
          <p class="err" id="pwerr"></p><div class="actions"><button class="btn" type="submit">Cambiar contraseña</button></div></form>
      </div>
    </div>`;
  $$('[data-urole]').forEach((sel) => (sel.onchange = async () => { try { await api('/users/' + sel.dataset.urole, { method: 'PUT', body: { role: sel.value } }); toast('Rol actualizado'); } catch (err) { toast(err.message, true); viewUsers(); } }));
  $$('[data-upass]').forEach((b) => (b.onclick = () => passwordInline(b, `/users/${b.dataset.upass}/password`)));
  $$('[data-udel]').forEach((b) => (b.onclick = () => confirmInline(b, 'Esa persona ya no podrá entrar al panel.', async () => { await api('/users/' + b.dataset.udel, { method: 'DELETE' }); toast('Acceso quitado'); viewUsers(); }, 'Quitar acceso')));
  $('#uform').onsubmit = async (e) => { e.preventDefault(); try { await api('/users', { method: 'POST', body: { name: $('#u-name').value, email: $('#u-email').value, role: $('#u-role').value, password: $('#u-pass').value } }); toast('Acceso creado'); viewUsers(); } catch (err) { $('#uerr').textContent = err.message; } };
  $('#pform').onsubmit = async (e) => { e.preventDefault(); try { await api('/me/password', { method: 'POST', body: { current: $('#p-cur').value, next: $('#p-new').value } }); toast('Contraseña cambiada'); e.target.reset(); } catch (err) { $('#pwerr').textContent = err.message; } };
}

// ── Emails automáticos ───────────────────────────────────
// Muestra un email dentro de un Shadow DOM para que los estilos del panel no lo alteren.
function showEmail(container, subject, html) {
  container.innerHTML = `<div class="mail-subject"><span class="small muted">Asunto</span><b>${esc(subject)}</b></div><div class="mail-frame"></div>`;
  const frame = container.querySelector('.mail-frame');
  const sr = frame.attachShadow({ mode: 'open' });
  sr.innerHTML = `<style>:host{all:initial;display:block} img{max-width:100%}</style>${html.replace(/<!doctype[^>]*>|<\/?(html|head|body)[^>]*>|<meta[^>]*>|<title>.*?<\/title>/gi, '')}`;
  // Los links del email se pueden probar: el de "recuperar mi bolsa" arma la bolsa en la tienda.
  sr.addEventListener('click', (e) => {
    const a = e.composedPath().find((x) => x.tagName === 'A');
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute('href') || '';
    const m = href.match(/[?&]carrito=([\w-]+)/);
    if (EMBED) { if (m && window.__SAMADHI_RECOVER_CART) { EMBED.exit?.(); window.__SAMADHI_RECOVER_CART(m[1]); } else toast('En la vista previa, este link no abre otra página.'); }
    else if (/^https?:/.test(href)) window.open(href, '_blank', 'noopener');
  });
}
async function viewEmails() {
  const d = await api('/emails');
  const S = d.settings;
  const groups = Object.entries(d.groups).map(([g, label]) => {
    const list = d.templates.filter((t) => t.group === g);
    return `<div class="card"><h2>${esc(label)}</h2><div class="mail-list">${list.map((t) => `
      <div class="mail-row">
        <label class="switch" title="${t.enabled ? 'Activado' : 'Desactivado'}"><input type="checkbox" data-en="${t.key}" ${t.enabled ? 'checked' : ''} aria-label="Enviar ${esc(t.label)}"><span></span></label>
        <div class="mail-meta"><b>${esc(t.label)}${t.edited ? ' <span class="pill s-paid">editado</span>' : ''}</b><span class="small muted">${esc(t.when)} · Para: ${esc(t.to)}${t.marketing ? ' · con link de baja' : ''}</span></div>
        <div class="actions"><button class="btn sm" data-pv="${t.key}">Ver</button><button class="btn sm" data-ed="${t.key}">Editar</button><button class="btn sm" data-test="${t.key}">Probar</button></div>
      </div>`).join('')}</div></div>`;
  }).join('');
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Plantillas de email</h1><div class="sub">${d.templates.filter((t) => t.enabled).length} de ${d.templates.length} activados · se mandan solos según lo que pasa en la tienda</div></div>
      <div class="actions"><button class="btn" id="runJobs">Revisar recordatorios ahora</button></div></div>
    ${d.smtp ? '' : `<div class="notice" style="margin-bottom:14px">${d.demo ? 'Vista previa en Vercel: los emails automáticos quedan en el historial. Las pruebas y “Lo que te probaste” salen de verdad solo a los emails autorizados en DEMO_EMAIL_TO, si está cargada la clave de Resend.' : 'Todavía falta configurar el envío (RESEND_API_KEY o SMTP_URL en el archivo .env). Mientras tanto los emails se generan y quedan en el historial, pero no salen.'}</div>`}
    <div class="grid g2" style="grid-template-columns:minmax(0,1fr) minmax(0,1.25fr)">
      <div class="grid" style="align-content:start">${groups}</div>
      <div class="grid" style="align-content:start">
        <div class="card form"><h2>Pruebas</h2><label class="fl"><span>Mandar las pruebas a</span><input id="testTo" type="email" value="${esc(localStorage.getItem('samadhi-test-to') || ME.email || '')}"><span class="help">Tocá “Probar” en cualquier email y llega con datos de ejemplo a esta dirección.</span></label>
          <div class="actions"><button class="btn primary" type="button" id="testAll">Mandarme los ${d.templates.length} emails</button><button class="btn" type="button" id="pvAll">Ver todos uno por uno</button></div></div>
        <div class="card" id="pvCard"><h2>Vista previa y edición</h2><div id="pvBox"><p class="muted">Tocá “Ver” en cualquier email para verlo como le llega a la clienta.</p></div></div>
        <form class="card form" id="mailSet" novalidate><h2>Tiempos de los recordatorios</h2>
          <div class="row"><label class="fl"><span>Carrito: primer aviso (horas después de dejar la bolsa)</span><input type="number" min="1" name="cartReminder1Hours" value="${S.cartReminder1Hours}"></label>
            <label class="fl"><span>Carrito: último aviso (horas después de dejar la bolsa)</span><input type="number" min="2" name="cartReminder2Hours" value="${S.cartReminder2Hours}"></label></div>
          <div class="row"><label class="fl"><span>Pago pendiente (horas)</span><input type="number" min="1" name="paymentReminderHours" value="${S.paymentReminderHours}"></label>
            <label class="fl"><span>Reserva por transferencia: avisar antes de vencer (horas)</span><input type="number" min="1" name="transferReminderHoursBefore" value="${S.transferReminderHoursBefore}"></label></div>
          <label class="fl"><span>Pedido sin retirar (días)</span><input type="number" min="1" name="pickupReminderDays" value="${S.pickupReminderDays}"></label>
          <label class="fl"><span>Avisos al equipo: emails</span><input name="staffEmails" value="${esc(S.staffEmails || '')}" placeholder="${esc(d.staffFallback || 'hola@samadhistyle.com.ar, ventas@…')}"><span class="help">Separados por coma. Reciben los pedidos nuevos, las reservas por transferencia y el stock bajo.</span></label>
          <div class="actions"><button class="btn primary" type="submit">Guardar tiempos</button></div>
        </form>
      </div>
    </div>
    <div class="card" style="margin-top:14px"><h2>Últimos emails</h2>
      ${d.log.length ? `<div class="tablewrap" style="border:0"><table><thead><tr><th>Fecha</th><th>Email</th><th>Para</th><th>Estado</th></tr></thead><tbody>
        ${d.log.map((l) => `<tr class="click" data-log="${l.id}"><td class="small">${date(l.at)}</td><td>${esc(d.templates.find((t) => t.key === l.template)?.label || l.template)}<div class="small muted">${esc(l.subject)}</div></td><td class="small">${esc(l.to_email)}</td><td><span class="pill ${l.status === 'enviado' ? 's-delivered' : l.status.startsWith('error') ? 's-low' : 's-pending_payment'}">${esc(l.status)}</span></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">Todavía no se mandó ningún email.</p>'}
    </div>`;
  let pvKey = null;
  const pv = async (key) => {
    pvKey = key;
    const r = await api('/emails/preview/' + key);
    const i = d.templates.findIndex((t) => t.key === key), t = d.templates[i];
    $('#pvBox').innerHTML = `<div class="actions" style="justify-content:space-between;margin-bottom:8px"><button class="btn sm" type="button" data-pvstep="-1" ${i ? '' : 'disabled'}>← Anterior</button><span class="small muted">${i + 1} de ${d.templates.length} · <b>${esc(t.label)}</b></span><button class="btn sm" type="button" data-pvstep="1" ${i < d.templates.length - 1 ? '' : 'disabled'}>Siguiente →</button></div><div id="pvInner"></div>`;
    showEmail($('#pvInner'), r.subject, r.html);
    $$('[data-pvstep]').forEach((b) => (b.onclick = () => pv(d.templates[i + Number(b.dataset.pvstep)].key)));
    $('#pvCard').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  $('#pvAll').onclick = () => pv(d.templates[0].key);
  // Editor: cambia asunto, título, texto principal, botón y nota final; los datos del pedido y el diseño se agregan solos.
  const edit = async (key) => {
    const t = d.templates.find((x) => x.key === key);
    if (key === 'tryon_followup') { $('#pvBox').innerHTML = '<p class="muted">Este email se edita al mandarlo, desde Probador → Quién se probó → Enviar email (ahí también podés guardar los textos por defecto).</p>'; $('#pvCard').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
    const r = await api('/emails/edit/' + key);
    const D = r.defaults, C = r.custom;
    const field = (k, label, rows = 0) => rows
      ? `<label class="fl"><span>${label}</span><textarea name="${k}" rows="${rows}" placeholder="${esc(D[k] || '')}">${esc(C[k] || '')}</textarea></label>`
      : `<label class="fl"><span>${label}</span><input name="${k}" value="${esc(C[k] || '')}" placeholder="${esc(D[k] || '')}"></label>`;
    $('#pvBox').innerHTML = `<form class="form" id="edForm">
        <p class="small muted" style="margin:0"><b>${esc(t.label)}</b> · ${esc(t.when)}<br>Lo que dejes vacío usa el texto original (se ve en gris). Los productos, totales, datos de pago y el diseño se agregan solos.</p>
        ${field('subject', 'Asunto')}${field('title', 'Título')}${field('intro', 'Texto principal', 4)}
        ${D.hasButton ? field('button', 'Texto del botón') : ''}${field('note', 'Nota final (letra chica)', 2)}
        <p class="small muted" style="margin:0">Variables: ${Object.entries(r.vars).map(([k, v]) => `<code title="${esc(v)}">${esc(k)}</code>`).join(' ')} · <code>**así**</code> para negrita · una línea en blanco separa párrafos.</p>
        <div class="actions"><button class="btn primary" type="submit">Guardar</button><button class="btn" type="button" id="edReset">Volver al original</button><button class="btn" type="button" id="edTest">Probar este</button></div>
      </form><div class="small muted" style="margin:12px 0 6px">Vista previa con datos de ejemplo</div><div id="edPv"></div>`;
    const f = $('#edForm');
    const vals = () => Object.fromEntries(['subject', 'title', 'intro', 'button', 'note'].filter((k) => f[k]).map((k) => [k, f[k].value]));
    let pt; const live = () => { clearTimeout(pt); pt = setTimeout(async () => { const p = await api('/emails/preview/' + key, { method: 'POST', body: vals() }); showEmail($('#edPv'), p.subject, p.html); }, 250); };
    f.addEventListener('input', live); live();
    f.onsubmit = async (e) => { e.preventDefault(); try { await api('/emails/custom/' + key, { method: 'PUT', body: vals() }); toast('Email guardado'); t.edited = Object.values(vals()).some((v) => v.trim()); } catch (err) { toast(err.message, true); } };
    $('#edReset').onclick = async () => { await api('/emails/custom/' + key, { method: 'PUT', body: {} }); toast('Volvió al texto original'); t.edited = false; edit(key); };
    $('#edTest').onclick = async () => { await api('/emails/custom/' + key, { method: 'PUT', body: vals() }); const to = $('#testTo').value.trim(); const r2 = await api('/emails/test', { method: 'POST', body: { key, to } }); toast(r2.status === 'enviado' ? `Te lo mandamos a ${to}` : `Generado: ${r2.status}`); };
    $('#pvCard').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  $$('[data-ed]').forEach((b) => (b.onclick = () => edit(b.dataset.ed).catch((e) => toast(e.message, true))));
  $('#testAll').onclick = async () => {
    const to = $('#testTo').value.trim(); const b = $('#testAll'); b.disabled = true; b.textContent = 'Mandando…';
    try { localStorage.setItem('samadhi-test-to', to); } catch {}
    try { const r = await api('/emails/test', { method: 'POST', body: { key: 'all', to } }); toast(`Listo: ${r.sent} emails de prueba para ${to}. El estado de cada uno queda en “Últimos emails”.`); setTimeout(viewEmails, r.pending ? 4000 : 0); }
    catch (e) { toast(e.message, true); b.disabled = false; }
  };
  $$('[data-pv]').forEach((b) => (b.onclick = () => pv(b.dataset.pv).catch((e) => toast(e.message, true))));
  $$('[data-test]').forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    const to = $('#testTo').value.trim();
    try { localStorage.setItem('samadhi-test-to', to); } catch {}
    try { const r = await api('/emails/test', { method: 'POST', body: { key: b.dataset.test, to } }); toast(r.status === 'enviado' ? `Te lo mandamos a ${to}` : `Generado: ${r.status}`); setTimeout(viewEmails, r.pending ? 2500 : 0); }
    catch (e) { toast(e.message, true); b.disabled = false; }
  }));
  $$('[data-en]').forEach((c) => (c.onchange = async () => {
    try { await api('/emails', { method: 'PUT', body: { enabled: { [c.dataset.en]: c.checked } } }); toast(c.checked ? 'Email activado' : 'Email desactivado'); }
    catch (e) { toast(e.message, true); c.checked = !c.checked; }
  }));
  $$('[data-log]').forEach((tr) => (tr.onclick = async () => { const r = await api('/emails/log/' + tr.dataset.log); showEmail($('#pvBox'), r.subject, r.html); $('#pvCard').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }));
  $('#mailSet').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/emails', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) }); toast('Tiempos guardados'); } catch (err) { toast(err.message, true); }
  };
  $('#runJobs').onclick = async (e) => {
    e.target.disabled = true;
    try { const r = await api('/emails/run', { method: 'POST' }); const n = r.carts + r.payment + r.transfer + r.pickup; toast(n ? `Se mandaron ${n} recordatorios` : 'No había recordatorios pendientes'); viewEmails(); }
    catch (err) { toast(err.message, true); e.target.disabled = false; }
  };
}

// ── Carritos ─────────────────────────────────────────────
const CART_ST = { active: ['Esperando', 's-pending_payment'], converted: ['Compró', 's-delivered'], awaiting_payment: ['Esperando el pago', 's-pending_payment'], unpaid: ['No pagó', 's-cancelled'], expired: ['Vencida', 's-cancelled'], empty: ['Vaciada', 's-cancelled'] };
async function viewCarts() {
  const d = await api('/carts');
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Carritos abandonados</h1><div class="sub">Bolsas de clientas que dejaron su email. Si no compran, les llega “Tenés un carrito esperándote”.</div></div></div>
    <div class="grid g4" style="margin-bottom:14px">
      <div class="card kpi accent"><div class="l">Esperando</div><div class="v">${num(d.stats.active)}</div><div class="l">bolsas sin comprar</div></div>
      <div class="card kpi"><div class="l">En bolsas</div><div class="v">${fmt(d.stats.activeValue)}</div><div class="l">valor a recuperar</div></div>
      <div class="card kpi"><div class="l">Recordadas</div><div class="v">${num(d.stats.reminded)}</div><div class="l">recibieron el email</div></div>
      <div class="card kpi"><div class="l">Recuperadas</div><div class="v">${num(d.stats.recovered)}</div><div class="l">compraron después del aviso</div></div>
    </div>
    ${d.rows.length ? `<div class="tablewrap"><table><thead><tr><th>Clienta</th><th>Prendas</th><th class="r">Total</th><th>Última actividad</th><th>Avisos</th><th>Estado</th></tr></thead><tbody>
      ${d.rows.map((c) => `<tr><td><b>${esc(c.name || '—')}</b><div class="small muted">${esc(c.email)}</div></td>
        <td><div class="cart-thumbs">${c.items.slice(0, 4).map((i) => `<img class="thumb" src="${esc(thumb(i.image))}" alt="${esc(i.name)}" title="${esc(i.name)} · ${esc(i.variant_label)}">`).join('')}</div><div class="small muted">${c.items.map((i) => esc(i.name)).join(', ')}</div></td>
        <td class="r n">${fmt(c.subtotal)}</td><td class="small">${date(c.updated_at)}</td><td class="n">${c.reminders}${c.last_reminder_at ? `<div class="small muted">${date(c.last_reminder_at)}</div>` : ''}</td>
        <td><span class="pill ${CART_ST[c.status]?.[1] || ''}">${CART_ST[c.status]?.[0] || c.status}</span>${c.order ? ` <a class="linkish small" href="#pedido/${c.order.id}">${esc(c.order.number)}</a>` : ''}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty">Todavía no hay bolsas guardadas. Se guardan cuando una clienta ingresa a su cuenta o escribe su email en el checkout.</div>'}`;
}

// ── Estadísticas ─────────────────────────────────────────
const AR_TODAY = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const dAdd = (k, n) => new Date(Date.parse(k + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const PRESETS = [
  ['hoy', 'Hoy', (t) => [t, t]], ['ayer', 'Ayer', (t) => [dAdd(t, -1), dAdd(t, -1)]], ['7', '7 días', (t) => [dAdd(t, -6), t]], ['30', '30 días', (t) => [dAdd(t, -29), t]],
  ['mes', 'Este mes', (t) => [t.slice(0, 8) + '01', t]],
  ['mespasado', 'Mes pasado', (t) => { const f = t.slice(0, 8) + '01'; const e = dAdd(f, -1); return [e.slice(0, 8) + '01', e]; }],
  ['90', '90 días', (t) => [dAdd(t, -89), t]], ['anio', 'Este año', (t) => [t.slice(0, 4) + '-01-01', t]], ['12m', '12 meses', (t) => [dAdd(t, -364), t]],
];
let STATS_F = { preset: '30' };
const dShort = (k) => new Date(k + 'T12:00:00Z').toLocaleDateString('es-AR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dLong = (k) => new Date(k + 'T12:00:00Z').toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
function delta(cur, prev, { invert = false, pct = false } = {}) {
  if (pct) { const d = Math.round((cur - prev) * 100); if (!d) return '<span class="delta">igual que antes</span>'; return `<span class="delta ${(d > 0) !== invert ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)} pts</span>`; }
  if (!prev) return cur ? '<span class="delta">sin datos antes</span>' : '<span class="delta">—</span>';
  const d = Math.round(((cur - prev) / prev) * 100);
  if (!d) return '<span class="delta">igual que antes</span>';
  return `<span class="delta ${(d > 0) !== invert ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)}%</span>`;
}
function barList(rows, { money = true, max = 8 } = {}) {
  if (!rows.length) return '<div class="empty small">Sin ventas en el período.</div>';
  const top = Math.max(...rows.map((x) => x.value)) || 1;
  const total = rows.reduce((a, x) => a + x.value, 0) || 1;
  return `<div class="hbars">${rows.slice(0, max).map((x) => `<div class="hbar" title="${esc(x.label)}: ${money ? fmt(x.value) : num(x.value)} · ${x.count} ${x.count === 1 ? 'pedido' : 'pedidos'}">
    <div class="hbar-t"><span>${esc(x.label)}</span><span class="n">${money ? fmt(x.value) : num(x.value)} <span class="muted">· ${Math.round((x.value / total) * 100)}%</span></span></div>
    <div class="hbar-track"><i style="width:${Math.max(1.5, (x.value / top) * 100)}%"></i></div></div>`).join('')}</div>`;
}
function salesChart(series, unit) {
  const W = 760, H = 220, L = 54, B = 26, T = 10, R = 8;
  const max = Math.max(...series.map((x) => x.revenue), 1);
  const nice = (() => { const p = 10 ** Math.floor(Math.log10(max)); const m = max / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; })();
  const n = series.length, bw = (W - L - R) / n, gap = Math.min(2, bw * 0.2);
  const y = (v) => T + (H - T - B) * (1 - v / nice);
  const short = (v) => (v >= 1e6 ? `${(v / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M` : v >= 1e3 ? `${Math.round(v / 1e3)} mil` : String(v));
  const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => `<line x1="${L}" x2="${W - R}" y1="${y(nice * f)}" y2="${y(nice * f)}" class="gl"/><text x="${L - 8}" y="${y(nice * f) + 4}" text-anchor="end" class="ax">$ ${short(nice * f)}</text>`).join('');
  const every = Math.ceil(n / 8);
  const lab = (k) => (unit === 'month' ? new Date(k + 'T12:00:00Z').toLocaleDateString('es-AR', { month: 'short', year: '2-digit', timeZone: 'UTC' }) : dShort(k));
  const tip = (x) => `${unit === 'week' ? 'Semana del ' : ''}${unit === 'month' ? lab(x.key) : dLong(x.key)}`;
  const bars = series.map((x, i) => {
    const h = Math.max(0, y(0) - y(x.revenue)), bx = L + i * bw + gap / 2, w = Math.max(1, bw - gap), rr = Math.min(4, w / 2, h);
    const path = h ? `M${bx},${y(0)} V${y(0) - h + rr} Q${bx},${y(0) - h} ${bx + rr},${y(0) - h} H${bx + w - rr} Q${bx + w},${y(0) - h} ${bx + w},${y(0) - h + rr} V${y(0)} Z` : '';
    return `<g class="bar" data-tip="${esc(tip(x))}|${fmt(x.revenue)}|${x.orders} ${x.orders === 1 ? 'pedido' : 'pedidos'} · ${x.units} u.">
      <rect x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}" class="hit"/>${path ? `<path d="${path}"/>` : ''}
      ${i % every === 0 ? `<text x="${bx + w / 2}" y="${H - 8}" text-anchor="middle" class="ax">${esc(lab(x.key))}</text>` : ''}</g>`;
  }).join('');
  return `<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Ventas por ${unit === 'day' ? 'día' : unit === 'week' ? 'semana' : 'mes'}">${grid}<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" class="base"/>${bars}</svg><div class="chart-tip" hidden></div></div>`;
}
async function viewStats() {
  const t = AR_TODAY();
  if (STATS_F.preset !== 'custom') { const p = PRESETS.find((x) => x[0] === STATS_F.preset) || PRESETS[3]; [STATS_F.from, STATS_F.to] = p[2](t); }
  const d = await api(`/stats?from=${STATS_F.from}&to=${STATS_F.to}`);
  const k = d.kpis, pv = d.prev, R = d.range;
  const unitTxt = { day: 'por día', week: 'por semana', month: 'por mes' }[R.unit];
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Ventas</h1><div class="sub">${dLong(R.from)} – ${dLong(R.to)} · ${R.days} ${R.days === 1 ? 'día' : 'días'}. Comparado con ${dLong(R.prevFrom)} – ${dLong(R.prevTo)}.</div></div></div>
    <div class="card stats-filter">
      <div class="seg" role="group" aria-label="Período">${PRESETS.map(([key, label]) => `<button type="button" data-preset="${key}" aria-pressed="${STATS_F.preset === key}">${label}</button>`).join('')}<button type="button" data-preset="custom" aria-pressed="${STATS_F.preset === 'custom'}">Elegir fechas</button></div>
      <form class="range" id="stRange"><label class="fl"><span>Desde</span><input type="date" name="from" value="${R.from}" max="${t}"></label><label class="fl"><span>Hasta</span><input type="date" name="to" value="${R.to}" max="${t}"></label><button class="btn" type="submit">Aplicar</button></form>
    </div>
    <div class="grid g4" style="margin:14px 0">
      <div class="card kpi accent"><div class="l">Ventas</div><div class="v">${fmt(k.revenue)}</div><div class="l">${delta(k.revenue, pv.revenue)} · antes ${fmt(pv.revenue)}</div></div>
      <div class="card kpi"><div class="l">Pedidos pagados</div><div class="v">${num(k.orders)}</div><div class="l">${delta(k.orders, pv.orders)} · ${num(k.units)} prendas</div></div>
      <div class="card kpi"><div class="l">Ticket promedio</div><div class="v">${fmt(k.avgTicket)}</div><div class="l">${delta(k.avgTicket, pv.avgTicket)}</div></div>
      <div class="card kpi"><div class="l">Clientas</div><div class="v">${num(k.customers)}</div><div class="l">${num(k.newCustomers)} nuevas · ${num(k.returning)} volvieron</div></div>
    </div>
    <div class="card"><div class="card-head"><h2>Ventas ${unitTxt}</h2><span class="small muted">Pedidos pagados, por fecha de pago</span></div>
      ${k.orders ? salesChart(d.series, R.unit) : '<div class="empty">No hubo ventas en este período.</div>'}
      ${k.orders ? `<details class="small" style="margin-top:8px"><summary class="muted">Ver como tabla</summary><div class="tablewrap" style="margin-top:8px"><table><thead><tr><th>${R.unit === 'day' ? 'Día' : R.unit === 'week' ? 'Semana desde' : 'Mes'}</th><th class="r">Ventas</th><th class="r">Pedidos</th><th class="r">Prendas</th></tr></thead><tbody>${d.series.filter((x) => x.orders).map((x) => `<tr><td>${dLong(x.key)}</td><td class="r n">${fmt(x.revenue)}</td><td class="r n">${x.orders}</td><td class="r n">${x.units}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
    </div>
    <div class="grid g4" style="margin:14px 0">
      <div class="card kpi"><div class="l">Pagos completados</div><div class="v">${Math.round(k.paidRate * 100)}%</div><div class="l">${delta(k.paidRate, pv.paidRate, { pct: true })} · ${num(k.unpaid)} sin pagar de ${num(k.checkouts)}</div></div>
      <div class="card kpi"><div class="l">Carritos recuperados</div><div class="v">${num(k.recoveredCarts)}</div><div class="l">${fmt(k.recoveredValue)} · de ${num(k.carts)} bolsas guardadas</div></div>
      <div class="card kpi"><div class="l">Descuentos dados</div><div class="v">${fmt(k.discounts)}</div><div class="l">transferencia y cupones</div></div>
      <div class="card kpi"><div class="l">Devoluciones</div><div class="v">${fmt(k.refunds)}</div><div class="l">${num(k.refundCount)} ${k.refundCount === 1 ? 'pedido' : 'pedidos'} · ${delta(k.refunds, pv.refunds, { invert: true })}</div></div>
    </div>
    <div class="grid g2" style="align-items:start">
      <div class="card"><h2>Lo más vendido</h2>${d.topProducts.length ? `<div class="tablewrap"><table><thead><tr><th>Producto</th><th class="r">Prendas</th><th class="r">Ventas</th></tr></thead><tbody>
        ${d.topProducts.map((p, i) => `<tr><td><div style="display:flex;gap:10px;align-items:center"><span class="rank n">${i + 1}</span>${p.image ? `<img class="thumb" src="${esc(thumb(p.image))}" alt="">` : ''}${p.id ? `<a class="linkish" href="#producto/${p.id}">${esc(p.name)}</a>` : esc(p.name)}</div></td><td class="r n">${num(p.units)}</td><td class="r n">${fmt(p.revenue)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty small">Sin ventas en el período.</div>'}</div>
      <div class="card"><h2>Por categoría</h2><p class="small muted" style="margin-top:-4px">Una prenda puede estar en más de una categoría.</p>${barList(d.byCategory)}</div>
    </div>
    <div class="grid g3" style="margin-top:14px;align-items:start">
      <div class="card"><h2>Cómo pagan</h2>${barList(d.byPayment)}</div>
      <div class="card"><h2>Cómo reciben</h2>${barList(d.byShipping)}</div>
      <div class="card"><h2>Dónde compran</h2>${barList(d.byProvince)}</div>
    </div>
    <div class="grid g2" style="margin-top:14px;align-items:start">
      <div class="card"><h2>Día de la semana</h2>${barList(d.byWeekday.filter((x) => x.count || k.orders), { max: 7 })}</div>
      <div class="card"><h2>Cupones</h2>${d.coupons.length ? `<div class="tablewrap"><table><thead><tr><th>Código</th><th class="r">Usos</th><th class="r">Descuento</th></tr></thead><tbody>${d.coupons.map((c) => `<tr><td class="n">${esc(c.label)}</td><td class="r n">${c.count}</td><td class="r n">${fmt(c.value)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty small">No se usaron cupones en este período.</div>'}</div>
    </div>`;
  $$('[data-preset]').forEach((b) => (b.onclick = () => {
    if (b.dataset.preset === 'custom') { STATS_F.preset = 'custom'; $$('[data-preset]').forEach((x) => x.setAttribute('aria-pressed', x === b)); $('#stRange [name=from]').focus(); return; }
    STATS_F = { preset: b.dataset.preset }; viewStats();
  }));
  $('#stRange').onsubmit = (e) => { e.preventDefault(); const f = e.target; if (!f.from.value || !f.to.value) return; STATS_F = { preset: 'custom', from: f.from.value, to: f.to.value }; viewStats(); };
  const wrap = $('.chart-wrap');
  if (wrap) {
    const tipEl = wrap.querySelector('.chart-tip');
    const show = (g) => {
      wrap.querySelectorAll('.bar.on').forEach((x) => x.classList.remove('on'));
      if (!g) { tipEl.hidden = true; return; }
      g.classList.add('on');
      const [when, money, rest] = g.dataset.tip.split('|');
      tipEl.innerHTML = `<div class="small muted">${esc(when)}</div><b class="n">${esc(money)}</b><div class="small">${esc(rest)}</div>`;
      tipEl.hidden = false;
      const hb = g.querySelector('.hit').getBoundingClientRect(), wb = wrap.getBoundingClientRect();
      const x = hb.left - wb.left + hb.width / 2;
      tipEl.style.left = Math.min(Math.max(x, 70), wb.width - 70) + 'px';
    };
    wrap.addEventListener('pointermove', (e) => show(e.target.closest?.('.bar')));
    wrap.addEventListener('pointerleave', () => show(null));
  }
}

// ── CRM · Emails que recibieron las clientas ─────────────
const mailState = { q: '', template: '', status: '', page: 1 };
async function viewCrmEmails() {
  const qs = new URLSearchParams(mailState);
  const d = await api('/crm/emails?' + qs);
  const st = d.stats;
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Emails</h1><div class="sub">Todo lo que les llegó a las clientas desde la tienda: confirmaciones, recordatorios, carritos y emails del probador.</div></div>
      <div class="actions">${isAdmin() ? '<a class="btn" href="#emails">Editar plantillas</a>' : ''}<a class="btn" href="/api/admin/customers.csv?seg=acepta">Descargar clientas que aceptan emails</a></div></div>
    <div class="grid g4" style="margin-bottom:14px">
      <div class="card kpi accent"><div class="l">Enviados · 30 días</div><div class="v">${num(st.sent30)}</div><div class="l">de ${num(st.total30)} generados</div></div>
      <div class="card kpi"><div class="l">Con error · 30 días</div><div class="v">${num(st.errors30)}</div><div class="l">${st.errors30 ? 'revisá el estado de cada uno' : 'todo salió bien'}</div></div>
      <div class="card kpi"><div class="l">Clientas</div><div class="v">${num(st.customers)}</div><div class="l">${num(st.customers - st.optOut)} aceptan recordatorios</div></div>
      <div class="card kpi"><div class="l">Dadas de baja</div><div class="v">${num(st.optOut)}</div><div class="l"><a class="linkish" href="#clientes/seg=baja">ver quiénes</a></div></div>
    </div>
    <div class="grid g2" style="grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);align-items:start">
      <div>
        <div class="toolbar"><input id="mq" type="search" placeholder="Buscar por email o asunto" value="${esc(mailState.q)}">
          <select id="mtpl" aria-label="Tipo de email" style="width:auto"><option value="">Todos los emails</option>${d.templates.map((t) => `<option value="${t.key}" ${mailState.template === t.key ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select>
          <select id="mst" aria-label="Estado" style="width:auto"><option value="">Todos los estados</option>${[['enviado', 'Enviados'], ['error', 'Con error'], ['dado de baja', 'No enviados (baja)']].map(([k, l]) => `<option value="${k}" ${mailState.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        ${d.rows.length ? `<div class="tablewrap"><table><thead><tr><th>Fecha</th><th>Email</th><th>Para</th><th>Estado</th></tr></thead><tbody>
          ${d.rows.map((l) => `<tr class="click" data-mlog="${l.id}"><td class="small">${date(l.at)}</td><td>${esc(l.label)}<div class="small muted">${esc(l.subject)}</div></td>
            <td class="small">${l.customer_id ? `<a class="linkish" href="#cliente/${l.customer_id}">${esc(l.customer_name || l.to_email)}</a><div class="muted">${esc(l.to_email)}</div>` : esc(l.to_email)}${l.order_number ? `<div class="muted">Pedido ${esc(l.order_number)}</div>` : ''}</td>
            <td><span class="pill ${l.status === 'enviado' ? 's-delivered' : String(l.status).startsWith('error') ? 's-low' : 's-pending_payment'}">${esc(l.status)}</span></td></tr>`).join('')}
        </tbody></table></div>
        ${d.total > d.per ? `<div class="actions" style="margin-top:12px;align-items:center"><span class="small muted">${(d.page - 1) * d.per + 1}–${Math.min(d.total, d.page * d.per)} de ${num(d.total)}</span>${d.page > 1 ? '<button class="btn" data-mpg="-1">Anteriores</button>' : ''}${d.page * d.per < d.total ? '<button class="btn" data-mpg="1">Siguientes</button>' : ''}</div>` : ''}`
        : '<div class="card empty">No hay emails con ese filtro.</div>'}
      </div>
      <div class="grid" style="align-content:start">
        <div class="card"><h2>Más enviados · 30 días</h2>${barList(st.byTemplate, { money: false, max: 8 })}</div>
        <div class="card" id="mpvCard"><h2>Vista del email</h2><div id="mpvBox"><p class="muted">Tocá un email de la lista para ver cómo le llegó a la clienta.</p></div></div>
      </div>
    </div>`;
  $$('[data-mpg]').forEach((b) => (b.onclick = () => { mailState.page += Number(b.dataset.mpg); viewCrmEmails(); }));
  $('#mtpl').onchange = (e) => { mailState.template = e.target.value; mailState.page = 1; viewCrmEmails(); };
  $('#mst').onchange = (e) => { mailState.status = e.target.value; mailState.page = 1; viewCrmEmails(); };
  let t; $('#mq').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { mailState.q = e.target.value; mailState.page = 1; viewCrmEmails().then(() => { const i = $('#mq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 300); };
  $$('[data-mlog]').forEach((tr) => (tr.onclick = async (e) => {
    if (e.target.closest('a')) return;
    try { const r = await api('/crm/emails/' + tr.dataset.mlog); showEmail($('#mpvBox'), r.subject, r.html || '<p>Este email no guardó su contenido.</p>'); $('#mpvCard').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    catch (err) { toast(err.message, true); }
  }));
}

// ── CRM · Promociones por email ──────────────────────────
const PROMO_ST = { borrador: ['Borrador', 's-pending_payment'], preparando: ['Preparando', 's-pending_payment'], enviando: ['Enviándose', 's-paid'], pausada: ['Pausada', 's-low'], enviada: ['Enviada', 's-delivered'] };
async function viewPromos(id) {
  const d = await api('/promos'), sale = id ? null : await api('/sale');
  const P = id && id !== 'nueva' ? await api('/promos/' + id) : null;
  if (id) return promoForm(d, P);
  const c = d.consent;
  const row = (p) => {
    const [l, cls] = PROMO_ST[p.status] || [p.status, ''], k = p.counts, tot = Object.values(k).reduce((a, n) => a + n, 0);
    const extra = [k.error && `${num(k.error)} con error`, k.baja && `${num(k.baja)} se dieron de baja antes`, k.vencida && `${num(k.vencida)} no salieron por la fecha`, k.incierto && `${num(k.incierto)} sin confirmar`].filter(Boolean).join(' · ');
    return `<tr class="click" data-href="#promociones/${p.id}"><td><b>${esc(p.subject || 'Sin asunto')}</b><div class="small muted">${date(p.started_at || p.created_at)}</div></td>
      <td><span class="pill ${cls}">${esc(l)}</span>${p.last_error ? `<div class="small muted">${esc(p.last_error)}</div>` : ''}</td><td>${tot ? `${num(k.enviado || 0)} de ${num(tot)}` : '—'}${extra ? `<div class="small muted">${extra}</div>` : ''}</td></tr>`;
  };
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Promociones</h1><div class="sub">Emails que escribís vos y les llegan a las clientas que aceptaron recibirlos.</div></div><div class="actions"><a class="btn primary" href="#promociones/nueva">Nueva promoción</a></div></div>
    ${d.resend ? '' : '<div class="notice" style="margin-bottom:14px">Todavía falta conectar Resend (RESEND_API_KEY en Vercel). Podés preparar borradores, pero no salen.</div>'}
    <div class="grid g4" style="margin-bottom:14px">
      <div class="card kpi accent"><div class="l">Aceptaron promociones</div><div class="v">${num(c.yes)}</div><div class="l">de ${num(c.total)} clientas</div></div>
      <div class="card kpi"><div class="l">Sin el dato</div><div class="v">${num(c.unknown)}</div><div class="l">no consta si aceptaron</div></div>
      <div class="card kpi"><div class="l">No aceptaron</div><div class="v">${num(c.no)}</div><div class="l">nunca reciben promociones</div></div>
      <div class="card kpi"><div class="l">Enviadas hoy</div><div class="v">${num(d.sentToday)}</div><div class="l">límite: ${num(d.dailyLimit)} por día</div></div>
    </div>
    ${d.promos.length ? `<div class="tablewrap"><table><thead><tr><th>Promoción</th><th>Estado</th><th>Enviadas</th></tr></thead><tbody>${d.promos.map(row).join('')}</tbody></table></div>` : '<div class="card empty">Todavía no hay promociones.</div>'}
    <form class="card form" id="saleForm" style="max-width:640px;margin-top:14px" novalidate><h2>Franja y descuento con fechas ${sale.live ? '<span class="pill s-delivered">activa ahora</span>' : sale.on && sale.starts > sale.today ? '<span class="pill s-paid">programada</span>' : ''}</h2>
      <p class="small muted" style="margin:0">Una franja arriba de toda la tienda y, si querés, un descuento en todas las prendas. Empieza y termina sola, y los precios de cada prenda no se modifican.</p>
      <label class="check"><input type="checkbox" name="on" ${sale.on ? 'checked' : ''}> <span>Activar en estas fechas</span></label>
      <label class="fl"><span>Texto de la franja</span><input name="text" maxlength="120" value="${esc(sale.text)}"></label>
      <label class="fl"><span>Descuento en toda la tienda (%)</span><input type="number" name="percent" min="0" max="90" value="${sale.percent}"><span class="help">0 = sólo la franja. Si una prenda ya tiene un precio promocional más bajo, queda ese.</span></label>
      <div class="row"><label class="fl"><span>Desde</span><input type="date" name="starts" value="${esc(sale.starts || sale.today)}"></label><label class="fl"><span>Hasta (inclusive)</span><input type="date" name="ends" value="${esc(sale.ends || sale.today)}"></label></div>
      <label class="check"><input type="checkbox" name="festive" ${sale.festive ? 'checked' : ''}> <span>Detalle navideño (dos estrellas doradas)</span></label>
      <div class="actions"><button class="btn" type="submit">Guardar</button></div></form>
    <form class="card form" id="prLimit" style="max-width:460px;margin-top:14px"><h2>Límite por día</h2>
      <label class="fl"><span>Promociones por día, como máximo</span><input type="number" name="dailyLimit" min="1" max="50000" value="${d.dailyLimit}"><span class="help">El plan gratis de Resend permite 100 emails por día en total. Dejá lugar para los avisos de pedidos.</span></label>
      <div class="actions"><button class="btn" type="submit">Guardar</button></div></form>`;
  $$('[data-href]').forEach((tr) => (tr.onclick = () => navTo(tr.dataset.href.slice(1))));
  $('#saleForm').onsubmit = async (e) => { e.preventDefault(); const f = e.target; try { await api('/sale', { method: 'PUT', body: { on: f.on.checked, text: f.text.value, percent: f.percent.value, starts: f.starts.value, ends: f.ends.value, festive: f.festive.checked } }); toast('Franja y descuento guardados'); viewPromos(); } catch (err) { toast(err.message, true); } };
  $('#prLimit').onsubmit = async (e) => { e.preventDefault(); try { await api('/promos/limit', { method: 'PUT', body: { dailyLimit: e.target.dailyLimit.value } }); toast('Límite guardado'); viewPromos(); } catch (err) { toast(err.message, true); } };
}
function promoForm(d, P) {
  const p = P || { subject: '', title: '', body: 'Hola {nombre},\n\n', button: 'Ver la tienda', link: '', product_ids: [], coupon_code: '', segment: '', include_unknown: 0, send_until: '', image_url: '', image_alt: '', status: 'borrador', counts: {} };
  const draft = p.status === 'borrador', dis = draft ? '' : 'disabled';
  let id = P?.id || null;
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>${draft ? (P ? 'Editar promoción' : 'Nueva promoción') : esc(p.subject)}</h1><div class="sub">${esc((PROMO_ST[p.status] || [p.status])[0])}${p.last_error ? ' · ' + esc(p.last_error) : ''}</div></div><div class="actions"><a class="btn" href="#promociones">Volver</a></div></div>
    <div class="grid g2" style="align-items:start">
      <form class="card form" id="prForm" novalidate>
        <label class="fl"><span>Asunto</span><input name="subject" maxlength="160" value="${esc(p.subject)}" ${dis}></label>
        <label class="fl"><span>Título</span><input name="title" maxlength="160" value="${esc(p.title)}" ${dis}></label>
        <label class="fl"><span>Texto</span><textarea name="body" rows="8" ${dis}>${esc(p.body)}</textarea><span class="help">{nombre} se reemplaza por el nombre de cada clienta. Si elegís un cupón, también podés usar {codigo}, {descuento} y {vence}.</span></label>
        <div class="row"><label class="fl"><span>Imagen de portada (opcional)</span><input name="image_url" value="${esc(p.image_url || '')}" placeholder="/media/navidad-probador.gif" ${dis}><span class="help">Enlace a una foto o a una imagen animada.</span></label>
          <label class="fl"><span>Qué muestra la imagen</span><input name="image_alt" maxlength="200" value="${esc(p.image_alt || '')}" ${dis}><span class="help">Se lee cuando el correo no carga las fotos.</span></label></div>
        <label class="fl"><span>Prendas (hasta 8)</span><select name="products" multiple size="7" ${dis}>${d.products.map((x) => `<option value="${x.id}" ${p.product_ids.includes(x.id) ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select><span class="help">Para elegir varias, mantené apretada la tecla Cmd o Ctrl. Las agotadas no salen en el email.</span></label>
        <label class="fl"><span>Cupón</span><select name="coupon_code" ${dis}><option value="">Sin cupón</option>${[...new Set([...d.coupons, p.coupon_code].filter(Boolean))].map((x) => `<option ${x === p.coupon_code ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
        <div class="row"><label class="fl"><span>Texto del botón</span><input name="button" maxlength="60" value="${esc(p.button)}" ${dis}></label>
          <label class="fl"><span>Enlace del botón (opcional)</span><input name="link" value="${esc(p.link)}" placeholder="La portada de la tienda" ${dis}></label></div>
        <label class="fl"><span>A quiénes</span><select name="segment" ${dis}><option value="">Todas las que aceptaron</option>${d.segments.map((s) => `<option value="${s.key}" ${s.key === p.segment ? 'selected' : ''}>${esc(s.label)} · ${esc(s.help)}</option>`).join('')}</select></label>
        <label class="fl"><span>Último día de envío (opcional)</span><input type="date" name="send_until" value="${esc(p.send_until || '')}" ${dis}><span class="help">Si el límite diario no alcanza, las que falten después de ese día no la reciben.</span></label>
        <label class="check"><input type="checkbox" name="include_unknown" ${p.include_unknown ? 'checked' : ''} ${dis}> <span>Sumar a las que no tienen el dato (el asunto empieza con “Publicidad”)</span></label>
        <p id="prCount" class="small muted"></p><p class="err" id="prErr"></p>
        <div class="actions">${draft ? `<button class="btn" type="submit">Guardar borrador</button><button class="btn primary" type="button" id="prSend" ${d.resend ? '' : 'disabled'}>Enviar…</button>${P ? '<button class="btn danger" type="button" id="prDel">Borrar</button>' : ''}`
          : p.status === 'enviando' ? '<button class="btn" type="button" id="prPause">Pausar</button>' : p.status === 'pausada' ? '<button class="btn primary" type="button" id="prResume">Seguir enviando</button>' : ''}</div>
      </form>
      <div class="grid" style="align-content:start">
        ${draft ? `<div class="card form"><h2>Prueba</h2><label class="fl"><span>Mandarme una prueba a</span><input id="prTo" type="email" value="${esc(localStorage.getItem('samadhi-test-to') || ME.email || '')}"></label><div class="actions"><button class="btn" type="button" id="prTest" ${d.resend ? '' : 'disabled'}>Mandar prueba</button></div></div>` : ''}
        <div class="card"><h2>Vista previa</h2><div id="prBox"></div></div>
      </div>
    </div>`;
  const f = $('#prForm');
  const vals = () => ({ subject: f.subject.value, title: f.title.value, body: f.body.value, button: f.button.value, link: f.link.value, product_ids: [...f.products.selectedOptions].map((o) => Number(o.value)), coupon_code: f.coupon_code.value, segment: f.segment.value, include_unknown: f.include_unknown.checked, send_until: f.send_until.value, image_url: f.image_url.value, image_alt: f.image_alt.value });
  const fail = (err) => { $('#prErr').textContent = err.message; };
  let count = 0, t;
  const refresh = async () => {
    try {
      const v = vals();
      const [pv, au] = await Promise.all([api('/promos/preview', { method: 'POST', body: v }), draft ? api('/promos/audience', { method: 'POST', body: v }) : null]);
      showEmail($('#prBox'), pv.subject, pv.html);
      if (au) {
        count = au.count;
        const days = Math.ceil(count / d.dailyLimit);
        $('#prCount').textContent = count ? `La reciben ${num(count)} clientas.${days > 1 ? ` Con el límite de ${num(d.dailyLimit)} por día, tarda unos ${num(days)} días.` : ''}` : 'Con esta selección no la recibe nadie.';
      }
      $('#prErr').textContent = '';
    } catch (err) { fail(err); }
  };
  f.oninput = () => { clearTimeout(t); t = setTimeout(refresh, 500); };
  refresh();
  const save = async () => { const r = await api(id ? '/promos/' + id : '/promos', { method: id ? 'PUT' : 'POST', body: vals() }); id = r.id; return r; };
  f.onsubmit = async (e) => { e.preventDefault(); if (!draft) return; try { await save(); toast('Borrador guardado'); navTo('promociones/' + id); } catch (err) { fail(err); } };
  $('#prTest')?.addEventListener('click', async (e) => {
    const to = $('#prTo').value.trim(); localStorage.setItem('samadhi-test-to', to); e.target.disabled = true;
    try { await api('/promos/test', { method: 'POST', body: { ...vals(), to } }); toast(`Te la mandamos a ${to}`); } catch (err) { toast(err.message, true); }
    e.target.disabled = false;
  });
  $('#prSend')?.addEventListener('click', async (e) => {
    const btn = e.target;
    try { await save(); await refresh(); } catch (err) { return fail(err); }
    if (!count) return fail(new Error('Con esta selección no la recibe nadie.'));
    const n = count;
    confirmInline(btn, `Le llega a ${num(n)} clientas. Una vez que sale, no se puede deshacer.`, async () => { try { await api(`/promos/${id}/send`, { method: 'POST', body: { expected: n } }); toast('La promoción empezó a salir'); navTo('promociones'); } catch (err) { fail(err); } }, `Enviar a ${num(n)}`);
  });
  $('#prDel')?.addEventListener('click', (e) => confirmInline(e.target, 'El borrador se borra.', async () => { try { await api('/promos/' + id, { method: 'DELETE' }); toast('Borrador borrado'); navTo('promociones'); } catch (err) { fail(err); } }, 'Borrar'));
  $('#prPause')?.addEventListener('click', async () => { try { await api(`/promos/${id}/pause`, { method: 'POST' }); viewPromos(id); } catch (err) { fail(err); } });
  $('#prResume')?.addEventListener('click', async () => { try { await api(`/promos/${id}/send`, { method: 'POST', body: {} }); viewPromos(id); } catch (err) { fail(err); } });
}

// ── Configuración · Google Analytics y Tag Manager ───────
async function viewTracking() {
  const t = await api('/tracking');
  const on = (v) => (v ? '<span class="pill s-delivered">conectado</span>' : '<span class="pill s-pending_payment">sin conectar</span>');
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Analytics y Tag Manager</h1><div class="sub">Medí de dónde vienen las visitas y qué campañas traen ventas.</div></div></div>
    <div class="grid g2" style="align-items:start">
      <form class="card form" id="trkForm" novalidate><h2>Conexiones</h2>
        <label class="fl"><span>Google Analytics 4 · ID de medición ${on(t.ga4Id)}</span><input name="ga4Id" value="${esc(t.ga4Id)}" placeholder="G-AB12CD34EF" autocomplete="off" spellcheck="false">
          <span class="help">En Analytics: Administrar → Flujos de datos → Web → ID de medición.</span></label>
        <label class="fl"><span>Google Tag Manager · ID del contenedor ${on(t.gtmId)}</span><input name="gtmId" value="${esc(t.gtmId)}" placeholder="GTM-AB12CDE" autocomplete="off" spellcheck="false">
          <span class="help">En Tag Manager, arriba a la derecha del contenedor. Sirve para sumar el píxel de Meta, TikTok o Google Ads sin tocar la tienda.</span></label>
        <label class="fl"><span>Píxel de Meta · ID del conjunto de datos ${on(t.metaPixelId)}</span><input name="metaPixelId" value="${esc(t.metaPixelId || '')}" placeholder="123456789012345" inputmode="numeric" autocomplete="off" spellcheck="false">
          <span class="help">En Meta: Administrador de eventos → Conjuntos de datos. Si ya lo cargás desde Tag Manager, dejalo vacío para no contar doble.</span></label>
        <div class="fl"><span>Catálogo para Meta y Google Merchant Center</span><input readonly value="${esc(location.origin)}/api/catalogo.xml" onclick="this.select()">
          <span class="help">Pegá esta dirección como origen de datos programado. Lleva precios, fotos y stock al día.</span></div>
        <label class="check"><input type="checkbox" name="ecommerce" ${t.ecommerce !== false ? 'checked' : ''}> Mandar los eventos de compra (ver prenda, sumar a la bolsa, iniciar compra y compra)</label>
        <div class="notice" style="font-size:13px">Si Google Analytics ya está configurado dentro de tu contenedor de Tag Manager, dejá vacío el ID de Analytics para no contar dos veces cada visita.</div>
        <p class="err" id="trkErr"></p>
        <div class="actions"><button class="btn primary" type="submit">Guardar</button><a class="btn" href="/" target="_blank" rel="noopener">Abrir la tienda ↗</a></div>
      </form>
      <div class="grid" style="align-content:start">
        <div class="card"><h2>Qué se mide</h2>
          <table><tbody>
            <tr><td><code>page_view</code></td><td class="small">Cada visita a la tienda y a la página de seguimiento del pedido.</td></tr>
            <tr><td><code>view_item</code></td><td class="small">Cuando abren una prenda.</td></tr>
            <tr><td><code>add_to_cart</code></td><td class="small">Cuando suman una prenda a la bolsa.</td></tr>
            <tr><td><code>begin_checkout</code></td><td class="small">Cuando pasan de la bolsa a completar sus datos.</td></tr>
            <tr><td><code>purchase</code></td><td class="small">Cuando el pago se acredita (una vez por pedido), con número, total, envío y prendas.</td></tr>
          </tbody></table>
          <p class="small muted">Los eventos usan el formato de comercio electrónico de Google Analytics 4, así que los informes de Monetización se completan solos. En Tag Manager llegan al dataLayer con esos mismos nombres.</p></div>
        <div class="card"><h2>Cómo comprobarlo</h2>
          <ol class="small" style="margin:0;padding-left:18px;display:grid;gap:6px">
            <li>Guardá los IDs y abrí la tienda en otra pestaña.</li>
            <li>En Analytics, entrá a Informes → Tiempo real: tu visita aparece en uno o dos minutos.</li>
            <li>En Tag Manager, usá Vista previa con la dirección de la tienda para ver cada evento.</li>
          </ol></div>
      </div>
    </div>`;
  $('#trkForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target; $('#trkErr').textContent = '';
    try { await api('/tracking', { method: 'PUT', body: { ga4Id: f.ga4Id.value, gtmId: f.gtmId.value, metaPixelId: f.metaPixelId.value, ecommerce: f.ecommerce.checked } }); toast('Medición guardada'); viewTracking(); }
    catch (err) { $('#trkErr').textContent = err.message; }
  };
}

// ── Estadísticas · Embudo de compras ─────────────────────
const fnl = { days: 30, canal: '' };
async function viewFunnel() {
  const r = await api(`/embudo?days=${fnl.days}${fnl.canal ? `&canal=${fnl.canal}` : ''}`);
  const pct = (n) => (r.total ? `${Math.round((n / r.total) * 100)}%` : '—');
  const seg = (k, label, opts) => `<div class="seg" role="group" aria-label="${label}">${opts.map(([v, l]) => `<button type="button" data-fnl="${k}:${v}" aria-pressed="${String(fnl[k]) === String(v)}">${l}</button>`).join('')}</div>`;
  const kpi = (l, v, sub, cls = '') => `<div class="card kpi ${cls}"><div class="l">${l}</div><div class="v">${num(v)}</div><div class="l">${sub}</div></div>`;
  const U = r.unpaid;
  $('#view').innerHTML = `<div class="page-head"><div><h1>Embudo de compras</h1><div class="sub">Hasta dónde llegó cada persona que entró a la tienda, y por qué no pudo pagar.</div></div></div>
    <div class="card stats-filter">${seg('days', 'Período', [[7, '7 días'], [30, '30 días'], [90, '90 días']])}${seg('canal', 'Canal', [['', 'Todos'], ['Meta', 'Meta'], ['Google', 'Google'], ['Otro', 'Otros']])}</div>
    <div class="grid g4" style="margin:14px 0">
      ${kpi('Quisieron pagar y no pudieron', r.wanted, `tocaron el botón de pagar${r.waiting ? ` · otras ${num(r.waiting)} tienen el pago pendiente` : ''}`, 'accent')}
      ${kpi('Tuvieron un problema', r.blocked, 'en cualquier paso, ver los motivos abajo')}
      ${kpi('Pedidos sin pagar', U.total, `${fmt(U.amount)} en total`)}
      ${kpi('Escribieron por WhatsApp', r.whatsapp, 'sin compra pagada en la web')}
    </div>
    ${r.total ? `<div class="card" style="margin-bottom:14px"><h2>Paso a paso</h2><div class="tablewrap" style="border:0"><table class="fnl"><thead><tr><th>Paso</th><th class="r">Personas</th><th></th><th class="r">Se quedaron acá</th></tr></thead><tbody>
      ${r.steps.map((s) => `<tr><td>${esc(s.label)}</td><td class="r n"><b>${num(s.n)}</b></td><td class="fnl-bar"><span><i style="width:${(s.n / r.total) * 100}%"></i></span><small>${pct(s.n)}</small></td><td class="r">${s.stayed ? `<b class="n">${num(s.stayed)}</b><div class="small muted">${esc(s.left)}</div>` : s.waiting ? '' : '<span class="muted">—</span>'}${s.waiting ? `<div class="small muted">${num(s.waiting)} con el pago pendiente</div>` : ''}</td></tr>`).join('')}</tbody></table></div></div>
    <div class="card" style="margin-bottom:14px"><h2>Por qué no pudieron</h2>${r.reasons.length ? `<table><tbody>${r.reasons.map((x) => `<tr><td>${esc(x.label)}</td><td class="r n"><b>${num(x.n)}</b></td></tr>`).join('')}</tbody></table>` : '<p class="muted">Nadie tuvo problemas en este período.</p>'}</div>
    <div class="card" style="margin-bottom:14px"><h2>Por campaña</h2><div class="tablewrap" style="border:0"><table><thead><tr><th>Campaña</th><th class="r">Entraron</th><th class="r">Sumaron a la bolsa</th><th class="r">Iniciaron la compra</th><th class="r">Quisieron pagar</th><th class="r">Con problemas</th><th class="r">Pagaron</th></tr></thead><tbody>
      ${r.campaigns.map((c) => `<tr><td>${esc(c.name || 'Sin nombre de campaña')}<div class="small muted">${c.canal === 'Otro' ? 'Otros' : esc(c.canal)}</div></td><td class="r n">${num(c.visits)}</td><td class="r n">${num(c.bag)}</td><td class="r n">${num(c.checkout)}</td><td class="r n">${num(c.tried)}</td><td class="r n">${num(c.blocked)}</td><td class="r n"><b>${num(c.paid)}</b></td></tr>`).join('')}</tbody></table></div></div>` : '<div class="card" style="margin-bottom:14px"><p class="muted">Todavía no hay visitas medidas en este período. Los pasos se cuentan desde que se publicó esta sección.</p></div>'}
    <div class="card"><h2>Hicieron el pedido y no lo pagaron</h2>${U.list.length ? `<div class="tablewrap" style="border:0"><table><thead><tr><th>Pedido</th><th>Clienta</th><th>Qué pasó</th><th class="r">Total</th></tr></thead><tbody>${U.list.map((o) => `<tr class="click" data-href="pedido/${o.id}"><td><a class="linkish" href="#pedido/${o.id}">${esc(o.number)}</a><div class="small muted">${date(o.created_at)}</div></td><td>${esc(o.name)}<div class="small muted">${esc(o.phone)}</div></td><td>${esc(o.why)}<div class="small muted">${STATUS[o.status]}</div></td><td class="r n">${fmt(o.total)}</td></tr>`).join('')}</tbody></table></div>${U.total > U.list.length ? `<p class="small muted" style="margin-top:8px">Se muestran los últimos ${U.list.length} de ${num(U.total)}.</p>` : ''}` : '<p class="muted">No hay pedidos sin pagar en este período.</p>'}</div>
    <p class="small muted" style="margin-top:10px">Cada persona se cuenta una vez por día y por navegador, sin guardar sus datos. En los pedidos sin pagar va uno por clienta, y no aparece quien después compró ni quien ya mandó el comprobante. El nombre de la campaña sale del utm_campaign del anuncio.</p>`;
  $$('[data-fnl]').forEach((b) => (b.onclick = () => { const [k, v] = b.dataset.fnl.split(':'); fnl[k] = k === 'days' ? Number(v) : v; viewFunnel().catch((e) => toast(e.message, true)); }));
  $$('tr[data-href]').forEach((tr) => (tr.onclick = () => navTo(tr.dataset.href)));
}

// ── Estadísticas · Ideas para vender más ─────────────────
const IDEA_TONE = { bad: 's-low', warn: 's-pending_payment', good: 's-delivered' };
const IDEA_WORD = { bad: 'Urgente', warn: 'Oportunidad', good: 'Para aprovechar' };
async function viewIdeas() {
  const d = await api('/insights/ideas');
  const s = d.summary;
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Ideas para vender más</h1><div class="sub">Salen de los pedidos, el stock, las clientas y los carritos de la tienda. Se actualizan solas.</div></div></div>
    <div class="grid g4" style="margin-bottom:14px">
      <div class="card kpi accent"><div class="l">Clientas que compraron</div><div class="v">${num(s.buyers)}</div><div class="l">${Math.round(s.repeatRate * 100)}% volvió a comprar</div></div>
      <div class="card kpi"><div class="l">Valor de una clienta</div><div class="v">${fmt(s.ltv)}</div><div class="l">lo que compra en promedio en total</div></div>
      <div class="card kpi"><div class="l">Ticket típico</div><div class="v">${fmt(s.ticket.median)}</div><div class="l">la mitad de los pedidos · último año</div></div>
      <div class="card kpi"><div class="l">Stock publicado</div><div class="v">${fmt(s.stockValue)}</div><div class="l">${fmt(s.quietValue)} sin ventas en 90 días</div></div>
    </div>
    ${d.ideas.length ? `<div class="ideas">${d.ideas.map((i) => `<div class="card idea t-${i.tone}">
        <div><span class="pill ${IDEA_TONE[i.tone]}">${IDEA_WORD[i.tone]}</span></div>
        <h2>${esc(i.title)}</h2><p class="small">${esc(i.text)}</p>
        ${i.link ? `<div class="actions"><a class="btn sm" href="${esc(i.link)}">${esc(i.cta || 'Ver')}</a></div>` : ''}</div>`).join('')}</div>`
      : '<div class="card empty">Todavía no hay datos suficientes. Cuando entren pedidos vas a ver ideas acá.</div>'}`;
}

// ── Estadísticas · Análisis de prendas ───────────────────
function prodRows(list, cols) {
  if (!list.length) return '<div class="empty small">Nada por acá.</div>';
  return `<div class="tablewrap" style="border:0"><table><thead><tr><th>Prenda</th>${cols.map((c) => `<th class="r">${c[0]}</th>`).join('')}</tr></thead><tbody>${list.map((p) => `<tr class="click" data-href="#producto/${p.id}">
    <td><div style="display:flex;gap:10px;align-items:center">${p.image ? `<img class="thumb" src="${esc(thumb(p.image))}" alt="">` : ''}<span>${esc(p.name)}${p.visible ? '' : ' <span class="small muted">(oculta)</span>'}</span></div></td>
    ${cols.map((c) => `<td class="r n">${c[1](p)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
async function viewProductInsights() {
  const d = await api('/insights/products');
  const T = d.totals;
  const cov = (p) => (p.coverage === null ? '—' : p.coverage <= 0 ? 'hoy' : `${p.coverage} días`);
  const maxShare = Math.max(0.01, ...d.sizes.map((x) => Math.max(x.soldShare, x.stockShare)));
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Análisis de prendas</h1><div class="sub">Qué rota, qué se está por agotar y qué stock está quieto. Ritmo de venta de los últimos 90 días.</div></div>
      <div class="actions"><a class="btn" href="#stock">Ir a stock y precios</a></div></div>
    <div class="grid g4" style="margin-bottom:14px">
      <div class="card kpi accent"><div class="l">Se agotan pronto</div><div class="v">${num(T.runningOut)}</div><div class="l">quedan menos de 3 semanas de stock</div></div>
      <div class="card kpi"><div class="l">Agotadas que se vendían</div><div class="v">${num(T.soldOutSelling)}</div><div class="l">vendieron en 90 días y hoy no hay</div></div>
      <div class="card kpi"><div class="l">Stock quieto</div><div class="v">${fmt(T.quietValue)}</div><div class="l">${num(T.quietCount)} prendas sin ventas en 90 días</div></div>
      <div class="card kpi"><div class="l">Stock publicado</div><div class="v">${num(T.stockUnits)} u.</div><div class="l">${fmt(T.stockValue)} a precio de venta · ${num(T.selling90)} de ${num(T.visible)} prendas vendieron</div></div>
    </div>
    <div class="grid g2" style="align-items:start">
      <div class="card"><h2>Se agotan pronto</h2><p class="small muted" style="margin-top:-4px">Al ritmo actual, el stock dura menos de 3 semanas. Conviene reponer.</p>
        ${prodRows(d.runningOut, [['Stock', (p) => `${p.stock} u.`], ['Vendidas 90 d', (p) => p.u90], ['Alcanza', cov]])}</div>
      <div class="card"><h2>Agotadas que se vendían</h2><p class="small muted" style="margin-top:-4px">Cada día sin stock es venta perdida.</p>
        ${prodRows(d.soldOut, [['Vendidas 90 d', (p) => p.u90], ['Facturó 90 d', (p) => fmt(p.r90)]])}</div>
    </div>
    <div class="grid g2" style="margin-top:14px;align-items:start">
      <div class="card"><h2>Las que más facturan · 90 días</h2>${prodRows(d.top90, [['Prendas', (p) => p.u90], ['Ventas', (p) => fmt(p.r90)], ['Stock', (p) => (p.stock === null ? '∞' : p.stock)]])}</div>
      <div class="card"><h2>Stock quieto</h2><p class="small muted" style="margin-top:-4px">Publicadas, con stock y sin ventas en 90 días. Ideas: destacarlas en un banner, sumarlas a looks o una promo puntual.</p>
        ${prodRows(d.quiet, [['Stock', (p) => `${p.stock} u.`], ['Inmovilizado', (p) => fmt(p.stockValue)], ['Última venta', (p) => (p.lastSale ? date(p.lastSale).slice(0, 5) + '/' + p.lastSale.slice(2, 4) : 'nunca')]])}</div>
    </div>
    <div class="grid g2" style="margin-top:14px;align-items:start">
      <div class="card"><h2>Talles: lo que se vende vs. lo que hay</h2><p class="small muted" style="margin-top:-4px">Último año. Si un talle se vende más de lo que hay en stock, conviene pedir más de ese talle.</p>
        ${d.sizes.length ? `<div class="sizes">${d.sizes.map((x) => `<div class="size-row"><b>${esc(x.label)}</b>
          <div class="size-bars"><div title="Ventas: ${num(x.units)} u."><i class="sold" style="width:${(x.soldShare / maxShare) * 100}%"></i><span>${Math.round(x.soldShare * 100)}% de las ventas</span></div>
          <div title="Stock: ${num(x.stock)} u."><i class="stock" style="width:${(x.stockShare / maxShare) * 100}%"></i><span>${Math.round(x.stockShare * 100)}% del stock</span></div></div>
          ${x.soldShare > x.stockShare * 1.4 && x.units >= 3 ? '<span class="pill s-low">falta</span>' : x.stockShare > x.soldShare * 1.8 && x.stock >= 5 ? '<span class="pill s-pending_payment">sobra</span>' : '<span></span>'}</div>`).join('')}</div>` : '<div class="empty small">Sin datos de talles todavía.</div>'}</div>
      <div class="card"><h2>Colores más vendidos · último año</h2>${barList(d.colors.map((c) => ({ label: c.label, value: c.units, count: c.units })), { money: false, max: 10 })}</div>
    </div>`;
}

// ── Estadísticas · Análisis de clientas ──────────────────
async function viewCustomerInsights() {
  const d = await api('/insights/customers');
  const T = d.totals, tm = d.time;
  const pct = (x) => Math.round(x * 100) + '%';
  const maxH = Math.max(1, ...tm.hours.map((h) => h.count));
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Análisis de clientas</h1><div class="sub">Quiénes vuelven, quiénes se alejan y cuándo compran. Incluye las ventas importadas de Tiendanube.</div></div>
      <div class="actions"><a class="btn" href="#clientes">Ver listados</a></div></div>
    <div class="grid g4" style="margin-bottom:14px">
      <div class="card kpi accent"><div class="l">Volvieron a comprar</div><div class="v">${pct(T.repeatRate)}</div><div class="l">de ${num(T.buyers)} clientas que compraron</div></div>
      <div class="card kpi"><div class="l">Facturación de las que vuelven</div><div class="v">${pct(T.repeatRevenueShare)}</div><div class="l">del total histórico</div></div>
      <div class="card kpi"><div class="l">Valor de una clienta</div><div class="v">${fmt(T.ltv)}</div><div class="l">${T.avgOrders.toLocaleString('es-AR', { maximumFractionDigits: 1 })} compras en promedio</div></div>
      <div class="card kpi"><div class="l">Vuelven en</div><div class="v">${T.medianGap === null ? '—' : `${num(T.medianGap)} días`}</div><div class="l">tiempo típico entre una compra y la siguiente</div></div>
    </div>
    <div class="card"><div class="card-head"><h2>Segmentos</h2><span class="small muted">Tocá uno para ver la lista y descargarla</span></div>
      <div class="segs">${d.segments.map((sg) => `<a class="seg-card t-${sg.tone}" href="#clientes/seg=${sg.key}">
        <span class="small muted">${esc(sg.label)}</span><b class="n">${num(sg.count)}</b>
        <span class="small">${sg.value ? `${fmt(sg.value)} · ${pct(sg.share)} de lo vendido` : '&nbsp;'}</span><span class="small muted">${esc(sg.help)}</span></a>`).join('')}</div></div>
    <div class="grid g2" style="margin-top:14px;align-items:start">
      <div class="card"><h2>Mejores clientas</h2><p class="small muted" style="margin-top:-4px">El 20% que más compra hace el ${pct(T.top20Share)} de la facturación.</p>
        ${d.top.length ? `<div class="tablewrap" style="border:0"><table><thead><tr><th>Clienta</th><th class="r">Compras</th><th class="r">Total</th><th>Última</th></tr></thead><tbody>${d.top.map((c) => `<tr ${c.id ? `class="click" data-href="#cliente/${c.id}"` : ''}><td>${esc(c.name || c.email)}<div class="small muted">${esc(c.email)}</div></td><td class="r n">${c.orders}</td><td class="r n">${fmt(c.spent)}</td><td class="small">${date(c.last_paid).slice(0, 5)}/${String(c.last_paid).slice(2, 4)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty small">Sin compras todavía.</div>'}</div>
      <div class="grid" style="align-content:start">
        <div class="card"><h2>¿Vuelven dentro de los 90 días?</h2><p class="small muted" style="margin-top:-4px">De las clientas que compraron por primera vez en cada trimestre, cuántas hicieron una segunda compra en 90 días.</p>
          ${d.cohorts.length ? `<table><tbody>${d.cohorts.map((c) => `<tr><td class="n">${esc(c.key.replace('-T', ' · T'))}</td><td class="r n">${num(c.nuevas)} nuevas</td><td class="r n">${c.maduro ? pct(c.nuevas ? c.volvieron / c.nuevas : 0) : '<span class="muted">en curso</span>'}</td></tr>`).join('')}</tbody></table>` : '<div class="empty small">Sin datos.</div>'}</div>
        <div class="card"><h2>Clientas nuevas por mes</h2>${barList(d.newByMonth.map((m) => ({ label: new Date(m.key + '-15T12:00:00Z').toLocaleDateString('es-AR', { month: 'short', year: 'numeric', timeZone: 'UTC' }), value: m.value, count: m.value })).reverse(), { money: false, max: 12 })}</div>
      </div>
    </div>
    <div class="grid g2" style="margin-top:14px;align-items:start">
      <div class="card"><h2>A qué hora compran</h2><p class="small muted" style="margin-top:-4px">Pedidos pagados del último año, por hora en que se hicieron.</p>
        <div class="hours" role="img" aria-label="Pedidos por hora del día">${tm.hours.map((h, i) => `<div title="${h.label}: ${h.count} ${h.count === 1 ? 'pedido' : 'pedidos'}"><i style="height:${(h.count / maxH) * 100}%"></i>${i % 3 === 0 ? `<span>${i}</span>` : ''}</div>`).join('')}</div></div>
      <div class="card"><h2>Qué día compran</h2>${barList(tm.week.map((w) => ({ ...w, label: w.label[0].toUpperCase() + w.label.slice(1) })), { max: 7 })}
        <p class="small muted">Ticket: la mitad de los pedidos son de menos de ${fmt(tm.ticket.median)}; 1 de cada 4 supera ${fmt(tm.ticket.p75)}.</p></div>
    </div>`;
}

// ── Probador virtual ─────────────────────────────────────
let PROB = null;
const probEngine = async () => PROB || (PROB = window.__PROBADOR || (await import('/assets/probador-engine.js')));
const KIND_ES = { top: 'Arriba', bottom: 'Abajo', full: 'Entera' };
const tryTab = { tab: 'personas', filter: 'todas', q: '', days: 30, pq: '' };
// Las fotos de Tiendanube se piden a través de la tienda para poder leer sus píxeles.
const proxied = (u) => (/^https:\/\/acdn(-us)?\.mitiendanube\.com\//.test(u) && !EMBED ? '/api/admin/img-proxy?u=' + encodeURIComponent(u) : u);
const loadImage = (src) => new Promise((ok, bad) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => bad(new Error('No pudimos cargar la foto.')); i.src = src; });
let SEG = false; // el servidor tiene instalado el recorte automático de ropa
async function prepareOne(row, imageIndex, kind) {
  const E = await probEngine();
  const img = await loadImage(proxied(row.images[imageIndex]));
  let g = null;
  if (SEG && !EMBED) {
    try { const mask = await loadImage(`/api/admin/tryon/mask/${row.id}?image=${imageIndex}&kind=${kind}`); g = await E.prepareGarmentFromMask(img, mask, kind); } catch { g = null; }
  }
  if (!g) g = await E.prepareGarment(img, kind, { short: E.isShort(row.name) && !/pantal|jean|wide/i.test(row.name) });
  if (!g) throw new Error('No encontramos a la modelo en esa foto. Probá con otra foto del producto.');
  return { data: g.canvas.toDataURL('image/webp', 0.86), pts: g.pts.map((p) => ({ name: p.name, x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 })), size: g.size, quality: g.quality, kind, image: imageIndex };
}

// Email "Lo que te probaste": elegir prendas, sumar un descuento, editar los textos y ver cómo queda antes de mandarlo.
async function tryonMailer(customerId, onSent) {
  const d = await api('/tryon/followup/' + customerId);
  const T = d.texts;
  const m = document.createElement('div'); m.className = 'g-modal';
  m.innerHTML = `<div class="card" style="width:min(1180px,100%);max-height:94vh"><div class="card-head"><h2>Email para ${esc(d.customer.name)}</h2><button class="btn sm" type="button" data-x>Cerrar</button></div>
    ${d.customer.optOut ? '<div class="notice">Esta clienta se dio de baja de los emails de recordatorio: no se le puede mandar.</div>' : ''}
    ${d.sent.length ? `<p class="small muted">Ya le mandaste este email ${d.sent.map((x) => `el ${date(x.at)}${x.coupon_code ? ` (código ${esc(x.coupon_code)})` : ''}`).join(', ')}.</p>` : ''}
    <div class="grid g2" style="grid-template-columns:minmax(300px,1fr) minmax(320px,1.1fr);align-items:start">
      <form class="form" id="tmForm">
        <div class="fl"><span>Para</span><input value="${esc(d.customer.name)} <${esc(d.customer.email)}>" readonly></div>
        <div class="fl"><span>Prendas que se probó (elegí cuáles van)</span>
          <div style="display:grid;gap:6px;max-height:260px;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:8px">${d.products.map((p) => `
            <label style="display:flex;gap:10px;align-items:center"><input type="checkbox" name="pid" value="${p.product_id}" ${p.inStock && p.visible ? 'checked' : ''}>${p.image ? `<img class="thumb" src="${esc(thumb(p.image))}" alt="" style="width:32px;height:42px">` : ''}
              <span style="flex:1">${esc(p.name)}<span class="small muted" style="display:block">${p.promo ? `<s>${fmt(p.price)}</s> ` : ''}${fmt(p.promo || p.price)} · se la probó ${p.times} ${p.times === 1 ? 'vez' : 'veces'}${p.added ? ' · la sumó a la bolsa' : ''}${!p.inStock ? ' · <b>sin stock</b>' : !p.visible ? ' · oculta' : ''}</span></span></label>`).join('')}</div></div>
        <div class="fl"><span>Descuento para que vuelva</span>
          <div class="row"><select name="dkind"><option value="none">Sin descuento</option><option value="percent">Porcentaje (%)</option><option value="fixed">Monto fijo ($)</option></select>
            <input name="dvalue" type="number" min="1" placeholder="10" value="10"><label class="fl" style="gap:2px"><input name="ddays" type="number" min="1" max="90" value="7"><span class="help">días de validez</span></label></div>
          <span class="help">Se crea un código único, de un solo uso, que solo sirve para ella. Lo ves después en Cupones.</span></div>
        <label class="fl"><span>Asunto</span><input name="subject" value="${esc(T.subject)}"></label>
        <label class="fl"><span>Título</span><input name="title" value="${esc(T.title)}"></label>
        <label class="fl"><span>Texto de apertura</span><textarea name="intro" rows="3">${esc(T.intro)}</textarea></label>
        <label class="fl"><span>Texto del descuento (solo si hay descuento)</span><textarea name="discount" rows="2">${esc(T.discount)}</textarea></label>
        <label class="fl"><span>Texto de cierre</span><textarea name="outro" rows="2">${esc(T.outro)}</textarea></label>
        <label class="fl"><span>Botón</span><input name="button" value="${esc(T.button)}"></label>
        <p class="small muted">Podés usar <code>{nombre}</code> <code>{codigo}</code> <code>{descuento}</code> <code>{vence}</code>. Las prendas, los precios y el código se agregan solos con el diseño de la tienda.</p>
        <label class="check"><input type="checkbox" name="save"> Guardar estos textos para los próximos emails</label>
        <button class="link-btn" type="button" data-restore style="justify-self:start">Volver a los textos originales</button>
        <p class="err" id="tmErr"></p>
        <div class="actions"><button class="btn primary" type="submit" ${d.customer.optOut ? 'disabled' : ''}>Enviar email</button></div>
      </form>
      <div><div class="small muted" style="margin-bottom:6px">Vista previa · <b id="tmSub"></b><br>Las “XXXX” del código se completan al enviar: cada clienta recibe un código único.</div><iframe id="tmPrev" sandbox="" title="Vista previa del email" style="width:100%;height:76vh;border:1px solid var(--line);border-radius:8px;background:#f4efe6"></iframe></div>
    </div></div>`;
  $('#view').appendChild(m);
  const f = m.querySelector('#tmForm');
  const payload = () => ({
    customer_id: customerId, product_ids: [...f.querySelectorAll('[name=pid]:checked')].map((c) => Number(c.value)),
    discount: { kind: f.dkind.value, value: f.dvalue.value, days: f.ddays.value },
    texts: Object.fromEntries(['subject', 'title', 'intro', 'discount', 'outro', 'button'].map((k) => [k, f[k].value])), save_default: f.save.checked,
  });
  let pt;
  const preview = () => { clearTimeout(pt); pt = setTimeout(async () => {
    m.querySelector('#tmErr').textContent = '';
    try { const r = await api('/tryon/followup/preview', { method: 'POST', body: payload() }); m.querySelector('#tmPrev').srcdoc = r.html; m.querySelector('#tmSub').textContent = r.subject; }
    catch (e) { m.querySelector('#tmErr').textContent = e.message; }
  }, 250); };
  f.addEventListener('input', preview); f.addEventListener('change', preview); preview();
  m.querySelector('[data-x]').onclick = () => m.remove();
  m.addEventListener('click', (e) => { if (e.target === m) m.remove(); });
  m.querySelector('[data-restore]').onclick = () => { for (const [k, v] of Object.entries(d.defaults)) f[k].value = v; preview(); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = f.querySelector('[type=submit]'); btn.disabled = true; btn.textContent = 'Enviando…';
    try {
      const r = await api('/tryon/followup', { method: 'POST', body: payload() });
      m.remove();
      toast(r.status === 'enviando…' ? `Enviando el email${r.coupon ? ` con el código ${r.coupon.code}` : ''}… el estado queda en Emails` : String(r.status).startsWith('enviado') ? `Email enviado${r.coupon ? ` con el código ${r.coupon.code}` : ''}` : `Quedó registrado (${r.status})${r.coupon ? ` · código ${r.coupon.code}` : ''}`);
      onSent?.();
    } catch (err) { m.querySelector('#tmErr').textContent = err.message; btn.disabled = false; btn.textContent = 'Enviar email'; }
  };
}

async function viewTryon() {
  const d = await api('/tryon');
  const S = d.settings, st = d.stats;
  SEG = !!d.segmentation;
  const own = S.engine === 'samadhi';
  const conv = st.month ? Math.round((st.added / st.month) * 100) : 0;
  // "Prendas" (recortes) solo sirve para el motor propio: con Gemini o FASHN la IA usa directamente la foto del producto.
  const tabs = [['personas', 'Quién se probó'], ...(own ? [['prendas', 'Prendas']] : []), ['uso', 'Uso'], ...(isAdmin() ? [['ajustes', 'Ajustes']] : [])];
  if (tryTab.tab === 'prendas' && !own) tryTab.tab = 'personas';
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Probador</h1><div class="sub">${own ? 'Motor propio: corre en el celular de la clienta, sin costo por prueba y sin que su foto salga del dispositivo.' : S.engine === 'gemini' ? 'IA de Google (Gemini): genera una foto de la clienta con la prenda puesta. Se paga por imagen.' : 'Motor FASHN: imagen generada con IA, 1 crédito por prueba.'}</div></div></div>
    <div class="seg" role="tablist" style="margin-bottom:14px">${tabs.map(([k, l]) => `<button type="button" role="tab" data-ttab="${k}" aria-pressed="${tryTab.tab === k}">${l}</button>`).join('')}</div>
    <div id="tryPane"></div>`;
  $$('[data-ttab]').forEach((b) => (b.onclick = () => { tryTab.tab = b.dataset.ttab; viewTryon(); }));
  const pane = $('#tryPane');
  if (tryTab.tab === 'personas') {
    pane.innerHTML = `<div class="toolbar"><input id="tpq" placeholder="Buscar por clienta, email o prenda" value="${esc(tryTab.pq)}"><select id="tpd">${[[7, 'Últimos 7 días'], [30, 'Últimos 30 días'], [90, 'Últimos 90 días'], [365, 'Último año']].map(([v, l]) => `<option value="${v}" ${tryTab.days === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div><div id="tpl"><p class="muted">Cargando…</p></div>`;
    const load = async () => {
      const r = await api(`/tryon/people?days=${tryTab.days}&q=${encodeURIComponent(tryTab.pq)}`);
      $('#tpl').innerHTML = `${!S.requireLogin ? '<div class="notice">El probador está abierto a cualquier visitante: solo aparecen acá quienes lo usaron con su cuenta. Para que pida cuenta siempre, activalo en Ajustes.</div>' : ''}
        <div class="grid g3" style="margin-bottom:14px"><div class="card kpi accent"><div class="l">Clientas que lo usaron</div><div class="v">${num(r.people.length)}</div><div class="l">en el período</div></div>
          <div class="card kpi"><div class="l">Pruebas con cuenta</div><div class="v">${num(r.people.reduce((a, x) => a + x.tries, 0))}</div><div class="l">${num(r.people.reduce((a, x) => a + x.added, 0))} sumadas a la bolsa</div></div>
          <div class="card kpi"><div class="l">Pruebas sin cuenta</div><div class="v">${num(r.anonymous)}</div><div class="l">${S.requireLogin ? 'de antes de pedir cuenta' : 'visitantes sin ingresar'}</div></div></div>
        ${r.people.length ? `<div class="card tablewrap"><table><thead><tr><th>Clienta</th><th>Prendas que se probó</th><th class="r">Pruebas</th><th class="r">A la bolsa</th><th>Última vez</th><th></th></tr></thead><tbody>
          ${r.people.map((x) => `<tr><td><a class="linkish" href="#cliente/${x.customer_id}"><b>${esc(x.name)}</b></a><div class="small muted">${esc(x.email)}${x.phone ? ` · ${esc(x.phone)}` : ''}</div></td>
            <td><div style="display:flex;flex-wrap:wrap;gap:8px">${x.products.slice(0, 8).map((p) => `<a href="#producto/${p.product_id}" title="${esc(p.name)} · ${p.times} ${p.times === 1 ? 'vez' : 'veces'}${p.added ? ' · la sumó a la bolsa' : ''}" style="display:flex;gap:6px;align-items:center;text-decoration:none;border:1px solid var(--line);border-radius:8px;padding:3px 8px 3px 3px;font-size:12px${p.added ? ';border-color:var(--ok)' : ''}">${p.image ? `<img class="thumb" src="${esc(thumb(p.image))}" alt="" style="width:28px;height:36px">` : ''}<span>${esc(p.name)}${p.times > 1 ? ` ×${p.times}` : ''}</span></a>`).join('')}${x.products.length > 8 ? `<span class="small muted">+${x.products.length - 8} más</span>` : ''}</div></td>
            <td class="r n">${num(x.tries)}</td><td class="r n">${num(x.added)}</td><td class="small">${date(x.last)}</td>
            <td class="r"><button class="btn sm" type="button" data-mailto="${x.customer_id}">Enviar email</button>${x.mailed ? `<div class="small muted" style="margin-top:4px">Enviado ${date(x.mailed)}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>
          <p class="small muted" style="margin-top:8px">Con borde verde: la prenda que después sumó a la bolsa. Las fotos de las clientas no se guardan; acá solo queda qué prenda se probó y cuándo.</p>` : '<div class="empty card">Todavía nadie usó el probador con su cuenta en este período.</div>'}`;
    };
    $('#tpl').onclick = (e) => { const b = e.target.closest('[data-mailto]'); if (b) tryonMailer(Number(b.dataset.mailto), load); };
    let t; $('#tpq').oninput = (e) => { tryTab.pq = e.target.value; clearTimeout(t); t = setTimeout(load, 250); };
    $('#tpd').onchange = (e) => { tryTab.days = Number(e.target.value); load(); };
    load();
    return;
  }
  if (tryTab.tab === 'uso') {
    pane.innerHTML = `<div class="grid g4" style="margin-bottom:14px">
      <div class="card kpi accent"><div class="l">Pruebas hoy</div><div class="v">${num(st.today)}</div><div class="l">${own ? 'sin costo' : `límite ${num(S.dailyLimit)} por día`}</div></div>
      <div class="card kpi"><div class="l">Últimos 30 días</div><div class="v">${num(st.month)}</div><div class="l">prendas probadas${!own && st.avgSeconds ? ` · ${st.avgSeconds} s en promedio${st.avgAiSeconds ? ` (IA: ${st.avgAiSeconds} s)` : ''}` : ''}</div></div>
      <div class="card kpi"><div class="l">Sumadas a la bolsa</div><div class="v">${conv}%</div><div class="l">${num(st.added)} después de probarse</div></div>
      <div class="card kpi"><div class="l">${own ? 'Prendas en el probador' : 'Fotos que no sirvieron'}</div><div class="v">${own ? num(d.garmentsOn ?? 0) : num(st.errors)}</div><div class="l">${own ? 'visibles en la tienda' : 'últimos 30 días'}</div></div></div>
      <div class="card"><h2>Lo más probado · 30 días</h2>${st.top.length ? `<div class="tablewrap"><table><thead><tr><th>Prenda</th><th class="r">Pruebas</th><th class="r">A la bolsa</th></tr></thead><tbody>
        ${st.top.map((p) => `<tr><td><div style="display:flex;gap:10px;align-items:center">${p.image ? `<img class="thumb" src="${esc(thumb(p.image))}" alt="">` : ''}<a class="linkish" href="#producto/${p.product_id}">${esc(p.name)}</a></div></td><td class="r n">${num(p.tries)}</td><td class="r n">${num(p.added)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty small">Todavía nadie usó el probador.</div>'}</div>`;
    return;
  }
  if (tryTab.tab === 'ajustes') {
    pane.innerHTML = `<form class="card" id="trSet" style="max-width:760px"><h2>Ajustes</h2>
      <label class="fl" style="flex-direction:row;align-items:center;gap:10px;margin-bottom:14px"><label class="switch"><input type="checkbox" name="enabled" ${S.enabled ? 'checked' : ''}><span></span></label><span>Mostrar el probador en la tienda</span></label>
      <label class="fl" style="flex-direction:row;align-items:center;gap:10px;margin-bottom:14px"><label class="switch"><input type="checkbox" name="requireLogin" ${S.requireLogin ? 'checked' : ''}><span></span></label><span>Pedir cuenta para usarlo <span class="small muted">(así sabés quién se probó cada prenda y evitás abusos)</span></span></label>
      <div class="fl"><span>Motor</span>
        <label class="radio-card"><input type="radio" name="engine" value="gemini" ${S.engine === 'gemini' ? 'checked' : ''}><span><b>Google Gemini (IA generativa)</b><small>Foto realista de la clienta con la prenda, en unos 10–20 segundos. Usa directamente la foto del producto: no hace falta preparar ni recortar prendas. Cuesta entre USD 0,03 y 0,07 por imagen. ${S.engine === 'gemini' && d.mock ? 'Falta GEMINI_API_KEY en el archivo .env.' : 'Si la IA no responde, la tienda usa el motor propio.'}</small></span></label>
        <label class="radio-card"><input type="radio" name="engine" value="samadhi" ${own ? 'checked' : ''}><span><b>Samadhi (propio)</b><small>Gratis e ilimitado. Calza las prendas preparadas sobre la foto o en vivo con la cámara. Es una simulación 2D: sirve para ver combinaciones y largos.</small></span></label>
        <label class="radio-card"><input type="radio" name="engine" value="fashn" ${S.engine === 'fashn' ? 'checked' : ''}><span><b>FASHN (IA generativa)</b><small>Imagen fotorrealista, unos 8 segundos y 1 crédito por prueba. ${S.engine === 'fashn' ? (d.mock ? 'Falta FASHN_API_KEY en el archivo .env.' : 'Conectado.') : ''}</small></span></label></div>
      <div class="row" style="margin-top:12px"><label class="fl"><span>FASHN · límite por día</span><input type="number" min="1" name="dailyLimit" value="${S.dailyLimit}"></label>
        <label class="fl"><span>IA · pruebas por persona, por hora</span><input type="number" min="1" name="perHour" value="${S.perHour}"></label>
        <label class="fl"><span>FASHN · calidad</span><select name="mode">${[['performance', 'Rápida'], ['balanced', 'Equilibrada'], ['quality', 'Máxima']].map(([k, l]) => `<option value="${k}" ${S.mode === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <button class="btn primary" type="submit" style="margin-top:12px">Guardar</button></form>`;
    $('#trSet').onsubmit = async (e) => {
      e.preventDefault(); const f = e.target;
      try { await api('/tryon', { method: 'PUT', body: { enabled: f.enabled.checked, requireLogin: f.requireLogin.checked, engine: f.engine.value, dailyLimit: f.dailyLimit.value, perHour: f.perHour.value, mode: f.mode.value } }); toast('Ajustes guardados'); viewTryon(); }
      catch (err) { toast(err.message, true); }
    };
    return;
  }
  // Prendas
  const rows = await api('/tryon/garments');
  let E = null;
  const kindGuess = (r) => (PROB || window.__PROBADOR)?.kindFor(r.name) || (PROB || window.__PROBADOR)?.kindFor(r.cats || '') || null;
  const draw = () => {
    const q = tryTab.q.toLowerCase();
    const list = rows.filter((r) => (tryTab.filter === 'todas' || (tryTab.filter === 'visibles' ? r.status === 'aprobada' : tryTab.filter === 'ocultas' ? r.status === 'oculta' : !r.url)) && (!q || r.name.toLowerCase().includes(q)));
    const on = rows.filter((r) => r.status === 'aprobada').length, off = rows.filter((r) => r.status === 'oculta').length, none = rows.filter((r) => !r.url).length;
    pane.innerHTML = `<div class="card" style="margin-bottom:14px;display:flex;gap:12px;align-items:center;flex-wrap:wrap">
        <div class="seg">${[['todas', `Todas (${rows.length})`], ['visibles', `En la tienda (${on})`], ['ocultas', `Ocultas (${off})`], ['sin', `Sin preparar (${none})`]].map(([k, l]) => `<button type="button" data-tf="${k}" aria-pressed="${tryTab.filter === k}">${l}</button>`).join('')}</div>
        <input type="search" id="tq" placeholder="Buscar prenda" value="${esc(tryTab.q)}" style="max-width:220px">
        <span style="flex:1"></span>${isAdmin() || ME.role === 'manager' ? `<button class="btn" type="button" id="prepAll" ${none ? '' : 'disabled'}>Preparar las que faltan</button>` : ''}</div>
      <p class="small muted" style="margin:-4px 0 12px">Cada prenda se recorta de la foto del producto (la modelo con la prenda puesta). Revisá que el recorte se vea limpio: si se ve mal, rehacelo con otra foto u ocultala. Accesorios y calzado no se pueden probar.
        ${SEG ? 'Recorte automático de ropa: activado.' : 'Para recortes precisos de las prendas nuevas instalá el recorte automático en el servidor (<code>npm run probador:instalar</code>).'}</p>
      <div class="garments">${list.map((r) => `<div class="garment ${r.status === 'oculta' ? 'off' : ''}" data-g="${r.id}">
        <div class="g-img">${r.url ? `<img src="${esc(r.url.replace(/^\//, EMBED ? '' : '/'))}" alt="" loading="lazy">` : `<span class="small muted">Sin preparar</span>`}</div>
        <div class="g-body"><b>${esc(r.name)}</b><div class="small muted">${esc(r.cats || '')}</div>
          ${r.url ? `<div class="g-row"><select data-kind aria-label="Tipo de prenda">${Object.entries(KIND_ES).map(([k, l]) => `<option value="${k}" ${r.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
            <label class="switch" title="Visible en la tienda"><input type="checkbox" data-on ${r.status === 'aprobada' ? 'checked' : ''} aria-label="Mostrar ${esc(r.name)} en el probador"><span></span></label></div>` : ''}
          <div class="g-row"><button class="btn sm" type="button" data-redo>${r.url ? 'Rehacer' : 'Preparar'}</button>${r.source === 'panel' ? '<span class="small muted">hecha en el panel</span>' : ''}</div></div></div>`).join('') || '<div class="card empty">No hay prendas con ese filtro.</div>'}</div>`;
    $$('[data-tf]').forEach((b) => (b.onclick = () => { tryTab.filter = b.dataset.tf; draw(); }));
    $('#tq').oninput = (e) => { tryTab.q = e.target.value; const pos = e.target.selectionStart; draw(); const t = $('#tq'); t.focus(); t.setSelectionRange(pos, pos); };
    $$('.garment').forEach((card) => {
      const r = rows.find((x) => x.id === Number(card.dataset.g));
      card.querySelector('[data-on]')?.addEventListener('change', async (e) => { r.status = e.target.checked ? 'aprobada' : 'oculta'; await api('/tryon/garments/' + r.id, { method: 'PUT', body: { status: r.status } }); toast(e.target.checked ? 'Visible en el probador' : 'Oculta en el probador'); draw(); });
      card.querySelector('[data-kind]')?.addEventListener('change', async (e) => { r.kind = e.target.value; await api('/tryon/garments/' + r.id, { method: 'PUT', body: { kind: r.kind } }); toast('Tipo actualizado: conviene rehacerla'); });
      card.querySelector('[data-redo]').onclick = () => redo(r);
    });
    const all = $('#prepAll');
    if (all) all.onclick = async () => {
      const todo = rows.filter((r) => !r.url && kindGuess(r) && !/calzado|accesorio|swim|pijama/i.test(r.cats || ''));
      if (!todo.length) { toast('No hay prendas para preparar (las que faltan son accesorios o no se reconoce el tipo)'); return; }
      all.disabled = true;
      let ok = 0;
      for (const [n, r] of todo.entries()) {
        all.textContent = `Preparando ${n + 1} de ${todo.length}…`;
        try {
          let best = null;
          for (const i of [0, 1].filter((i) => r.images[i])) { const g = await prepareOne(r, i, kindGuess(r)); if (!best || g.quality > best.quality) best = g; }
          await api('/tryon/garments/' + r.id, { method: 'POST', body: { ...best, status: best.quality >= 0.6 ? 'aprobada' : 'oculta' } }); ok++;
        } catch {}
      }
      toast(`Listas ${ok} de ${todo.length}. Revisá las que quedaron ocultas.`);
      viewTryon();
    };
  };
  const redo = async (r) => {
    E = await probEngine();
    const kind = r.kind || kindGuess(r) || 'top';
    const m = document.createElement('div'); m.className = 'g-modal';
    m.innerHTML = `<div class="card"><div class="card-head"><h2>${esc(r.name)}</h2><button class="btn sm" type="button" data-x>Cerrar</button></div>
      <p class="small muted">Lo mejor: subí una <b>foto de la prenda sola</b>, de frente, recortada (PNG con fondo transparente) o sobre fondo blanco liso. Si no, elegí una foto del producto donde se vea la prenda puesta, de frente y de cuerpo entero.</p>
      <label class="btn primary" style="margin:6px 0 4px">Subir foto de la prenda sola<input type="file" accept="image/png,image/webp,image/jpeg" id="gflat" hidden></label>
      <div class="small muted" style="margin:8px 0 2px">O usar una foto del producto:</div>
      <div class="g-pick">${r.images.map((u, i) => `<button type="button" data-i="${i}"><img src="${esc(thumb(u))}" alt="Foto ${i + 1}"></button>`).join('')}</div>
      <label class="fl" style="max-width:220px"><span>Tipo</span><select id="gk">${Object.entries(KIND_ES).map(([k, l]) => `<option value="${k}" ${kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <div class="g-res" id="gres"><span class="small muted">Tocá una foto para recortar la prenda.</span></div></div>`;
    $('#view').appendChild(m);
    m.querySelector('[data-x]').onclick = () => m.remove();
    let last = null;
    const showResult = (g) => {
      last = g;
      $('#gres').innerHTML = `<div class="g-img big"><img src="${g.data}" alt="Recorte"></div><div class="g-row"><button class="btn primary" type="button" id="gsave">Guardar y mostrar</button>${g.flat ? '<span class="small muted">Prenda sola: se ubica por su forma</span>' : `<span class="small muted">Puntaje automático ${Math.round(g.quality * 100)}%</span>`}</div>`;
      $('#gsave').onclick = async () => { await api('/tryon/garments/' + r.id, { method: 'POST', body: { ...last, status: 'aprobada' } }); toast('Prenda guardada'); m.remove(); viewTryon(); };
    };
    m.querySelector('#gflat').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      $('#gres').innerHTML = '<span class="small muted">Preparando la prenda…</span>';
      try {
        const url = URL.createObjectURL(f); const img = await loadImage(url);
        const g = await E.prepareFlatGarment(img, $('#gk').value); URL.revokeObjectURL(url);
        if (!g) throw new Error('No encontramos la prenda en esa foto. Usá un PNG recortado o fondo blanco liso.');
        // Se guarda a un tamaño razonable para que cargue rápido en la tienda.
        const k = Math.min(1, 900 / Math.max(g.size[0], g.size[1]));
        const c = document.createElement('canvas'); c.width = Math.round(g.size[0] * k); c.height = Math.round(g.size[1] * k); c.getContext('2d').drawImage(g.canvas, 0, 0, c.width, c.height);
        showResult({ data: c.toDataURL('image/webp', 0.9), pts: g.pts.map((p) => ({ name: p.name, x: Math.round(p.x * k * 10) / 10, y: Math.round(p.y * k * 10) / 10 })), size: [c.width, c.height], quality: 1, kind: $('#gk').value, image: 0, flat: true });
      } catch (err) { $('#gres').innerHTML = `<span class="small" style="color:var(--bad)">${esc(err.message)}</span>`; }
    };
    m.querySelectorAll('[data-i]').forEach((b) => (b.onclick = async () => {
      $('#gres').innerHTML = '<span class="small muted">Recortando… la primera vez tarda unos segundos.</span>';
      try {
        showResult(await prepareOne(r, Number(b.dataset.i), $('#gk').value));
      } catch (err) { $('#gres').innerHTML = `<span class="small" style="color:var(--bad)">${esc(err.message)}</span>`; }
    }));
  };
  probEngine().then(draw, draw);
}

// ── Contenido de la tienda ───────────────────────────────
async function viewContent() {
  const d = await api('/content');
  let faq = d.faq.map((x) => ({ ...x }));
  const faqHTML = () => faq.map((x, i) => `<div class="faq-ed" data-i="${i}">
      <div class="faq-ed-n">${i + 1}</div>
      <div class="faq-ed-f"><input data-k="q" value="${esc(x.q)}" placeholder="Pregunta" aria-label="Pregunta ${i + 1}"><textarea data-k="a" rows="3" placeholder="Respuesta" aria-label="Respuesta ${i + 1}">${esc(x.a)}</textarea></div>
      <div class="faq-ed-b"><button type="button" class="btn sm" data-mv="-1" ${i ? '' : 'disabled'} aria-label="Subir">↑</button><button type="button" class="btn sm" data-mv="1" ${i < faq.length - 1 ? '' : 'disabled'} aria-label="Bajar">↓</button><button type="button" class="btn sm" data-rm aria-label="Quitar">✕</button></div></div>`).join('');
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Contenido</h1><div class="sub">Preguntas frecuentes de la home, términos y condiciones, política de cambios, privacidad y reseñas de Google.</div></div></div>
    <form class="card" id="faqF"><div class="card-head"><h2>Preguntas frecuentes</h2><span class="small muted">Se muestran en la home, en este orden. Podés usar **negrita**.</span></div>
      <div id="faqEd">${faqHTML()}</div>
      <div style="display:flex;gap:8px;margin-top:12px"><button type="button" class="btn" id="faqAdd">Agregar pregunta</button><button class="btn primary" type="submit">Guardar preguntas</button></div></form>
    <div class="grid g2" style="margin-top:14px;align-items:start">
      <form class="card legal-ed" data-field="terms"><div class="card-head"><h2>Términos y condiciones</h2></div>
        <p class="small muted">Formato: <code>### Subtítulo</code>, <code>- ítem</code>, <code>**negrita**</code>. Conviene que lo revise quien asesora a la tienda.</p>
        <textarea name="terms" rows="18">${esc(d.terms)}</textarea><button class="btn primary" type="submit">Guardar términos</button></form>
      <form class="card legal-ed" data-field="returns"><div class="card-head"><h2>Cambios y devoluciones</h2></div>
        <p class="small muted">Incluye el derecho de arrepentimiento de 10 días que exige la ley. El Botón de arrepentimiento está en el pie de todas las páginas.</p>
        <textarea name="returns" rows="18">${esc(d.returns)}</textarea><button class="btn primary" type="submit">Guardar política</button></form>
      <form class="card legal-ed" data-field="privacy"><div class="card-head"><h2>Política de privacidad</h2></div>
        <p class="small muted">Si cambiás de servicio de pagos, envíos o probador, o activás Google Analytics, actualizá este texto.</p>
        <textarea name="privacy" rows="18">${esc(d.privacy)}</textarea><button class="btn primary" type="submit">Guardar privacidad</button></form>
    </div>
    <form class="card" id="revF" style="margin-top:14px"><div class="card-head"><h2>Reseñas de Google</h2><span class="pill ${d.google.connected ? 's-delivered' : 's-pending_payment'}">${d.google.connected ? 'Ficha conectada' : 'Falta conectar la ficha'}</span></div>
      <p class="small muted">${d.google.connected ? 'Se muestran las reseñas de tu ficha de Google (Google entrega hasta 5, las más relevantes). Se actualizan cada 12 horas.' : 'Para mostrarlas hacen falta la clave de Google Places API y el Place ID de tu ficha en el archivo .env (GOOGLE_PLACES_API_KEY y GOOGLE_PLACE_ID). Mientras tanto la sección no aparece en la tienda.'}</p>
      <div class="row"><label class="fl" style="flex-direction:row;align-items:center;gap:10px"><label class="switch"><input type="checkbox" name="reviewsEnabled" ${d.reviewsEnabled ? 'checked' : ''}><span></span></label><span>Mostrar la sección en la home</span></label>
      <label class="fl"><span>Mostrar reseñas desde</span><select name="reviewsMinRating">${[[0, 'Todas'], [3, '3 estrellas'], [4, '4 estrellas'], [5, '5 estrellas']].map(([v, l]) => `<option value="${v}" ${Number(d.reviewsMinRating) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <button class="btn" type="submit">Guardar</button></form>`;
  const sync = () => { $$('#faqEd .faq-ed').forEach((row) => { const i = Number(row.dataset.i); faq[i] = { q: row.querySelector('[data-k=q]').value, a: row.querySelector('[data-k=a]').value }; }); };
  const redraw = () => { $('#faqEd').innerHTML = faqHTML(); };
  $('#faqEd').addEventListener('click', (e) => {
    const row = e.target.closest('.faq-ed'); if (!row) return; const i = Number(row.dataset.i);
    if (e.target.closest('[data-rm]')) { sync(); faq.splice(i, 1); redraw(); }
    const mv = e.target.closest('[data-mv]'); if (mv) { sync(); const j = i + Number(mv.dataset.mv); [faq[i], faq[j]] = [faq[j], faq[i]]; redraw(); }
  });
  $('#faqAdd').onclick = () => { sync(); faq.push({ q: '', a: '' }); redraw(); $$('#faqEd [data-k=q]').at(-1).focus(); };
  const save = async (body, msg) => { try { await api('/content', { method: 'PUT', body }); toast(msg); } catch (err) { toast(err.message, true); } };
  $('#faqF').onsubmit = (e) => { e.preventDefault(); sync(); save({ faq: faq.filter((x) => x.q.trim() && x.a.trim()) }, 'Preguntas guardadas'); };
  $$('.legal-ed').forEach((f) => (f.onsubmit = (e) => { e.preventDefault(); save({ [f.dataset.field]: f.querySelector('textarea').value }, 'Texto guardado'); }));
  $('#revF').onsubmit = (e) => { e.preventDefault(); const f = e.target; save({ reviewsEnabled: f.reviewsEnabled.checked, reviewsMinRating: Number(f.reviewsMinRating.value) }, 'Ajustes guardados'); };
}

const WD_ST = { nuevo: ['Nuevo', 's-pending_payment'], 'en curso': ['En curso', 's-preparing'], resuelto: ['Resuelto', 's-delivered'], rechazado: ['Rechazado', 's-cancelled'] };
async function viewWithdrawals() {
  const rows = await api('/withdrawals');
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Arrepentimientos</h1><div class="sub">Pedidos hechos con el Botón de arrepentimiento. La clienta ya recibió su código por email; coordiná la devolución y hacé el reintegro desde el pedido.</div></div></div>
    ${rows.length ? `<div class="tablewrap"><table><thead><tr><th>Código</th><th>Pedido</th><th>Clienta</th><th>Motivo</th><th>Fecha</th><th>Estado</th></tr></thead><tbody>
      ${rows.map((w) => `<tr><td class="n"><b>${esc(w.code)}</b></td><td>${w.order_id ? `<a class="linkish" href="#pedido/${w.order_id}">${esc(w.order_number)}</a>` : esc(w.order_number)}</td>
        <td>${esc(w.name)}<div class="small muted">${esc(w.email)}</div></td><td class="small">${esc(w.reason || '—')}</td><td class="small">${date(w.created_at)}</td>
        <td><select data-wd="${w.id}" aria-label="Estado de ${esc(w.code)}">${Object.entries(WD_ST).map(([k, [l]]) => `<option value="${k}" ${w.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty">Todavía nadie usó el Botón de arrepentimiento.</div>'}`;
  $$('[data-wd]').forEach((s) => (s.onchange = async () => { await api('/withdrawals/' + s.dataset.wd, { method: 'PUT', body: { status: s.value } }); toast('Estado actualizado'); }));
}

// ── Lince / Dragonfish ───────────────────────────────────
const LINCE_MODE = {
  directo: ['Conectado a Dragonfish', 's-delivered', 'La tienda lee el stock de Dragonfish sola, cada pocos minutos.'],
  agente: ['Agente del local', 's-delivered', 'El programa instalado en la PC del local manda el stock. Si deja de llegar, revisá que la PC esté prendida.'],
  prueba: ['Modo prueba', 's-pending_payment', 'Todavía faltan las claves de Dragonfish. “Sincronizar ahora” simula una lectura con el stock actual para que veas cómo funciona.'],
};
async function viewLince() {
  const d = await api('/lince');
  const [mLabel, mCls, mText] = LINCE_MODE[d.mode];
  const det = d.detail || {};
  const lastRun = d.last[0];
  const cov = d.coverage || { products: 0, withCode: 0 };
  $('#view').innerHTML = `
    <div class="page-head"><div><h1>Lince</h1><div class="sub">Stock y precios desde Dragonfish (Zoo Logic). El local manda: la web toma lo que dice Lince.</div></div>
      <div class="actions">${d.mode !== 'agente' ? '<button class="btn primary" id="lnSync">Sincronizar ahora</button>' : ''}</div></div>
    <div class="card" style="margin-bottom:14px;display:flex;gap:14px;align-items:center;flex-wrap:wrap"><span class="pill ${mCls}">${mLabel}</span><span class="small muted" style="flex:1;min-width:240px">${mText}</span></div>
    <div class="grid g4" style="margin-bottom:14px">
      <div class="card kpi accent"><div class="l">Última lectura</div><div class="v" style="font-size:22px">${d.lastOkAt ? date(d.lastOkAt) : '—'}</div><div class="l">${lastRun?.error ? 'la última falló' : 'sin errores'}</div></div>
      <div class="card kpi"><div class="l">Actualizadas</div><div class="v">${num(lastRun && !lastRun.error ? lastRun.updated : 0)}</div><div class="l">variantes en la última</div></div>
      <div class="card kpi"><div class="l">Sin cruzar</div><div class="v">${num(det.notFound?.length || 0)}</div><div class="l">filas de Lince sin producto</div></div>
      <div class="card kpi"><div class="l">Con artículo</div><div class="v">${num(cov.withCode)} / ${num(cov.products)}</div><div class="l">productos visibles</div></div>
    </div>
    <div class="grid g2" style="align-items:start">
      <div class="card"><h2>Pedidos web para cargar en Lince</h2>
        <p class="small muted">Ventas pagadas en la web. Hasta que las marques como cargadas, la tienda las descuenta del stock que manda Lince, así no se vende dos veces la misma prenda.</p>
        ${d.pendingOrders.length ? d.pendingOrders.map((o) => `<div class="mail-row" style="align-items:flex-start"><div style="flex:1"><b><a class="linkish" href="#pedido/${o.id}">${esc(o.number)}</a></b> · ${esc(o.name)} <span class="small muted">· ${date(o.paid_at)}</span>
            <div class="small muted">${o.items.map((i) => `${i.qty} × ${esc(i.ref_code || '¿sin artículo?')} ${esc(i.variant_label || '')}`).join('<br>')}</div></div>
            <button class="btn sm" data-loaded="${o.id}">Ya está en Lince</button></div>`).join('') : '<div class="empty small">No hay ventas web pendientes de cargar.</div>'}
      </div>
      <div class="card"><h2>Sin cruzar en la última lectura</h2>
        <p class="small muted">Artículos de Lince que no encontramos en la tienda. Para cruzarlos, poné el mismo código en el campo <b>Artículo</b> del producto y usá los mismos colores y talles.</p>
        ${det.notFound?.length ? `<div class="tablewrap"><table><thead><tr><th>Artículo</th><th>Color</th><th>Talle</th><th class="r">Stock</th></tr></thead><tbody>${det.notFound.slice(0, 40).map((r) => `<tr><td class="n">${esc(r.articulo)}</td><td>${esc(r.color || '—')}</td><td>${esc(r.talle || '—')}</td><td class="r n">${num(r.qty)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty small">Todo cruzado.</div>'}
        ${det.missing ? `<p class="small muted" style="margin-top:10px">${num(det.missing)} variantes de la tienda no vinieron en la lectura de Lince (quedaron con su stock anterior).</p>` : ''}
      </div>
    </div>
    ${det.changes?.length ? `<div class="card" style="margin-top:14px"><h2>Cambios de la última lectura</h2><div class="tablewrap"><table><thead><tr><th>Producto</th><th>Variante</th><th class="r">Antes</th><th class="r">Ahora</th></tr></thead><tbody>
      ${det.changes.map((c) => `<tr><td>${esc(c.name)}</td><td class="small">${esc(c.variant || '—')}</td><td class="r n">${c.from ?? '∞'}</td><td class="r n"><b>${c.to}</b></td></tr>`).join('')}</tbody></table></div></div>` : ''}
    ${isAdmin() ? `<form class="card" id="lnSet" style="margin-top:14px"><h2>Ajustes</h2>
      <div class="row"><label class="fl"><span>Leer Dragonfish cada (minutos, conexión directa)</span><input type="number" min="5" name="autoMinutes" value="${d.settings.autoMinutes}"></label>
      <label class="fl" style="flex-direction:row;align-items:center;gap:10px"><label class="switch"><input type="checkbox" name="updatePrices" ${d.settings.updatePrices ? 'checked' : ''}><span></span></label><span>También tomar los precios de Lince</span></label></div>
      <button class="btn" type="submit">Guardar</button></form>` : ''}
    <div class="card" style="margin-top:14px"><h2>Historial</h2>${d.last.length ? `<div class="tablewrap"><table><thead><tr><th>Cuándo</th><th>Origen</th><th class="r">Filas</th><th class="r">Actualizadas</th><th class="r">Sin cruzar</th><th>Resultado</th></tr></thead><tbody>
      ${d.last.map((l) => `<tr><td class="small">${date(l.at)}</td><td class="small">${esc(l.source)}</td><td class="r n">${num(l.rows)}</td><td class="r n">${num(l.updated)}${l.prices ? ` <span class="small muted">· ${l.prices} precios</span>` : ''}</td><td class="r n">${num(l.not_found)}</td><td class="small">${l.error ? `<span style="color:var(--bad,#a33)">${esc(l.error)}</span>` : 'Bien'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty small">Todavía no hubo ninguna lectura.</div>'}</div>`;
  const sync = $('#lnSync');
  if (sync) sync.onclick = async () => {
    sync.disabled = true; sync.textContent = 'Leyendo Lince…';
    try { const r = await api('/lince/sync', { method: 'POST' }); toast(`${r.updated} variantes actualizadas · ${r.notFound} sin cruzar`); viewLince(); }
    catch (err) { toast(err.message, true); viewLince(); }
  };
  $$('[data-loaded]').forEach((b) => (b.onclick = async () => { await api(`/lince/orders/${b.dataset.loaded}/loaded`, { method: 'POST' }); toast('Marcado como cargado en Lince'); viewLince(); }));
  const f = $('#lnSet');
  if (f) f.onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/lince', { method: 'PUT', body: { autoMinutes: f.autoMinutes.value, updatePrices: f.updatePrices.checked } }); toast('Ajustes guardados'); } catch (err) { toast(err.message, true); }
  };
}

// ── Alarma de pedidos ────────────────────────────────────
// Suena cuando un pedido queda pagado, en cada dispositivo que tenga el panel abierto. Prendida por defecto; se apaga por dispositivo.
const alarm = { on: true, last: null, ctx: null, ringing: false, owed: false, rows: [], timer: 0, busy: false, title: document.title };
try { alarm.on = localStorage.getItem('samadhi-alarma') !== 'no'; alarm.last = localStorage.getItem('samadhi-ultimo-pago') === null ? null : Number(localStorage.getItem('samadhi-ultimo-pago')) || 0; } catch {}
const soundReady = () => alarm.ctx?.state === 'running';
function renderAlarm() {
  const b = $('#alarm'); if (!b) return;
  const st = !alarm.on ? 'off' : soundReady() ? 'on' : 'wait';
  b.hidden = false; b.dataset.state = st; b.setAttribute('aria-pressed', alarm.on);
  b.textContent = { off: 'Alarma apagada', on: 'Alarma prendida', wait: 'Tocá para que suene' }[st];
  b.title = { off: 'Tocá para que suene cuando entra un pedido pagado', on: 'Suena cuando entra un pedido pagado. Tocá para apagarla', wait: 'El navegador no deja sonar hasta que tocás la página' }[st];
}
// Los navegadores sólo permiten sonido después de un toque o una tecla en la página.
async function unlockSound() {
  if (!alarm.on || soundReady()) return;
  try {
    if (!alarm.ctx) { alarm.ctx = new (window.AudioContext || window.webkitAudioContext)(); alarm.ctx.onstatechange = renderAlarm; }
    await alarm.ctx.resume();
  } catch {}
  renderAlarm();
  if (alarm.owed && soundReady()) ring();
}
/** Campanilla de dos notas, tres veces (unos 4 segundos). */
function ring() {
  if (!alarm.on) return;
  if (!soundReady()) { alarm.owed = true; return; }
  alarm.owed = false;
  if (alarm.ringing) return;
  alarm.ringing = true; setTimeout(() => (alarm.ringing = false), 4000);
  const c = alarm.ctx, t0 = c.currentTime + 0.05;
  for (let i = 0; i < 3; i++) for (const [freq, at] of [[880, 0], [1318.5, 0.22], [1760, 0.44]]) for (const [mult, vol] of [[1, 0.45], [2, 0.12]]) {
    const o = c.createOscillator(), g = c.createGain(), t = t0 + i * 1.25 + at;
    o.frequency.value = freq * mult;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.85);
  }
}
function renderNewOrders() {
  const box = $('#newOrder'), n = alarm.rows.length;
  document.title = n ? `(${n}) Pedido nuevo · Samadhi` : alarm.title;
  box.hidden = !n;
  if (!n) return;
  const o = alarm.rows[0];
  box.innerHTML = `<div><b>${n > 1 ? `${n} pedidos nuevos` : `Pedido nuevo ${esc(o.number)}`}</b><span>${n > 1 ? alarm.rows.slice(0, 3).map((r) => esc(r.number)).join(', ') + (n > 3 ? '…' : '') : `${esc(o.name)} · ${fmt(o.total)} · ${STATUS[o.status] || ''}`}</span></div>
    <button class="btn sm primary" data-see>${n > 1 ? 'Ver pedidos' : 'Ver pedido'}</button><button class="btn sm" data-close>Cerrar</button>`;
  const done = () => { alarm.rows = []; renderNewOrders(); };
  box.querySelector('[data-see]').onclick = () => { done(); navTo(n > 1 ? 'pedidos' : 'pedido/' + o.id); };
  box.querySelector('[data-close]').onclick = done;
}
async function checkNewOrders() {
  if (alarm.busy || $('#app').hidden) return;
  alarm.busy = true;
  try {
    const d = await api('/orders/new' + (alarm.last !== null ? '?after=' + alarm.last : ''));
    alarm.last = d.last;
    try { localStorage.setItem('samadhi-ultimo-pago', d.last); } catch {}
    if (d.rows.length) {
      alarm.rows = [...d.rows, ...alarm.rows];
      renderNewOrders(); ring();
      // Si está mirando el resumen o la primera página de pedidos, se actualiza sola.
      const sec = currentHash() || 'resumen';
      if (sec === 'resumen') viewDashboard().catch(() => {});
      else if (sec === 'pedidos' && !ordersState.q && ordersState.page === 1 && ROOT.activeElement !== $('#oq')) viewOrders().catch(() => {});
    }
  } catch {} finally { alarm.busy = false; }
}
function startAlarm() {
  if (EMBED) return;
  renderAlarm(); unlockSound(); checkNewOrders();
  if (alarm.timer) return;
  alarm.timer = setInterval(checkNewOrders, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { unlockSound(); checkNewOrders(); } });
  for (const ev of ['pointerup', 'keydown']) document.addEventListener(ev, (e) => { if (!e.target.closest?.('#alarm')) unlockSound(); });
  $('#alarm').onclick = async () => {
    if (alarm.on && !soundReady()) { alarm.owed = true; await unlockSound(); return; }
    alarm.on = !alarm.on;
    try { localStorage.setItem('samadhi-alarma', alarm.on ? 'si' : 'no'); } catch {}
    if (alarm.on) { alarm.owed = true; await unlockSound(); if (alarm.owed) ring(); } else { alarm.owed = false; alarm.ctx?.suspend(); }
    renderAlarm();
  };
}

// ── Arranque ─────────────────────────────────────────────
async function boot() {
  try { ME = await api('/me'); } catch { return; }
  $('#login').hidden = true; $('#app').hidden = false;
  $('#whoami').innerHTML = `<b>${esc(ME.name || ME.email)}</b><span>${esc(ME.roleLabel || '')}</span>`;
  if (EMBED) embedHash = 'resumen';
  route();
  startAlarm();
}
window.__adminBoot = boot;
if (!EMBED && /[?&]reset=./.test(location.search)) openReset();
else if (!EMBED?.manualBoot) boot();
