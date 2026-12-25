// Plantillas de los emails automáticos de Samadhi Style.
// Sin dependencias: las usa el servidor y también la vista previa en el navegador.
//
// Cada plantilla recibe un contexto `c`:
//   c.store  { name, url, whatsapp, instagram }
//   c.name   nombre de la clienta (o del equipo en los avisos internos)
//   c.order  { number, total, subtotal, discount, shippingCost, shippingLabel, items[{name, variant_label, qty, unit_price, image}], paymentMethod }
//   c.links  { order, shop, cart, reset, unsubscribe, panel }
//   c.transfer { holder, bank, cbu, alias, hours, discount }   c.tracking { number, url }   c.pickup { address, hours }
//   c.cart   { items[...], total }   c.lowStock [{ name, variant, stock }]

const e = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const money = (n) => '$ ' + Math.round(Number(n) || 0).toLocaleString('es-AR');
const first = (n) => e(String(n || '').trim().split(/\s+/)[0] || '');
const abs = (c, u) => (!u ? '' : /^https?:/.test(u) ? u : `${c.store.url}/${String(u).replace(/^\//, '')}`);

const INK = '#191816', IVORY = '#f4efe6', PAPER = '#faf7f1', SAND = '#e3d6c3', MUTED = '#6d675d', OLIVE = '#4c5a3d';
const SERIF = "Georgia,'Times New Roman',serif";
const SANS = "Helvetica,Arial,sans-serif";

function button(href, label) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:28px auto 6px"><tr><td style="background:${INK}">
    <a href="${e(href)}" style="display:inline-block;padding:14px 30px;font-family:${SANS};font-size:11px;letter-spacing:3px;color:${IVORY};text-decoration:none;text-transform:uppercase">${e(label)}</a></td></tr></table>`;
}
function items(c, list, { prices = true } = {}) {
  const rows = (list || []).map((i) => `<tr>
    <td width="64" style="padding:10px 12px 10px 0;vertical-align:top">${i.image ? `<img src="${e(abs(c, i.image))}" width="56" height="74" alt="" style="display:block;width:56px;height:74px;object-fit:cover;background:${SAND}">` : `<div style="width:56px;height:74px;background:${SAND}"></div>`}</td>
    <td style="padding:10px 0;font-family:${SERIF};font-size:16px;color:${INK};vertical-align:top">${e(i.name)}<div style="font-family:${SANS};font-size:12px;color:${MUTED};margin-top:4px">${e(i.variant_label || '')}${i.qty > 1 ? ` · ${i.qty} u.` : ''}</div></td>
    ${prices ? `<td align="right" style="padding:10px 0;font-family:${SANS};font-size:14px;color:${INK};vertical-align:top;white-space:nowrap">${money(i.unit_price * (i.qty || 1))}</td>` : ''}</tr>`).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${SAND};border-bottom:1px solid ${SAND};margin:22px 0">${rows}</table>`;
}
function totals(o) {
  const row = (k, v, strong) => `<tr><td style="padding:3px 0;font-family:${SANS};font-size:${strong ? 15 : 13}px;color:${strong ? INK : MUTED}">${k}</td><td align="right" style="padding:3px 0;font-family:${strong ? SERIF : SANS};font-size:${strong ? 20 : 13}px;color:${INK}">${v}</td></tr>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${row('Productos', money(o.subtotal))}${o.discount ? row('Descuentos', '− ' + money(o.discount)) : ''}${row(e(o.shippingLabel || 'Envío'), o.shippingCost ? money(o.shippingCost) : 'Sin cargo')}${row('Total', money(o.total), true)}</table>`;
}
function box(inner) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0"><tr><td style="background:${IVORY};padding:18px 20px;font-family:${SANS};font-size:14px;line-height:1.7;color:${INK}">${inner}</td></tr></table>`;
}
const p = (t) => `<p style="margin:0 0 14px;font-family:${SANS};font-size:15px;line-height:1.65;color:${INK}">${t}</p>`;
// Enlace visible debajo del botón (por si el correo no muestra botones): abre la bolsa armada.
const cartLink = (c) => { const u = abs(c, c.links.cart); return `<p style="margin:4px 0 0;text-align:center;font-family:${SANS};font-size:12px;line-height:1.6;color:${MUTED}">¿No ves el botón? Recuperá tu bolsa acá:<br><a href="${e(u)}" style="color:${OLIVE};word-break:break-all">${e(u.replace(/^\.\//, c.store.name.toLowerCase().replace(/\s+/g, '') + '.com.ar/'))}</a></p>`; };
const small = (t) => `<p style="margin:14px 0 0;font-family:${SANS};font-size:12px;line-height:1.6;color:${MUTED}">${t}</p>`;

// La Disposición 4/2009 (DNPDP) pide transcribir estos dos textos en cada email de publicidad.
const LEGAL_PROMO = 'Ley 25.326, art. 27, inc. 3: «El titular podrá en cualquier momento solicitar el retiro o bloqueo de su nombre de los bancos de datos a los que se refiere el presente artículo.» Decreto 1558/01, anexo I, art. 27, párr. 3: «En toda comunicación con fines de publicidad que se realice por correo, teléfono, correo electrónico, Internet u otro medio a distancia a conocer, se deberá indicar, en forma expresa y destacada, la posibilidad del titular del dato de solicitar el retiro o bloqueo, total o parcial, de su nombre de la base de datos. A pedido del interesado, se deberá informar el nombre del responsable o usuario del banco de datos que proveyó la información.»';

/** Marco común: marfil, logotipo, título en itálica y pie con la frase de la marca. */
export function layout(c, { preheader = '', title, body, marketing = false }) {
  const contact = [c.store.whatsapp && `WhatsApp ${e(c.store.whatsapp)}`, c.store.instagram && `@${e(String(c.store.instagram).replace('@', ''))}`].filter(Boolean).join(' · ');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)}</title></head>
<body style="margin:0;padding:0;background:${IVORY}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${e(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${IVORY}"><tr><td align="center" style="padding:32px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${PAPER}">
  <tr><td align="center" style="padding:40px 28px 6px">
    <a href="${e(c.store.url)}" style="text-decoration:none;color:${INK}"><div style="font-family:${SERIF};font-size:32px;letter-spacing:2px;line-height:1">SAMADHI</div>
    <div style="font-family:${SANS};font-size:10px;letter-spacing:9px;padding-left:9px;margin-top:6px">STYLE</div></a>
    <div style="width:1px;height:30px;background:${INK};margin:20px auto 0"></div></td></tr>
  <tr><td align="center" style="padding:18px 32px 4px"><div style="font-family:${SERIF};font-style:italic;font-size:26px;line-height:1.25;color:${INK}">${c.__title || title}</div></td></tr>
  <tr><td style="padding:18px 36px 34px">${body}</td></tr>
  <tr><td align="center" style="padding:22px 28px 30px;border-top:1px solid ${SAND}">
    <div style="font-family:${SERIF};font-style:italic;font-size:16px;color:${INK}">Lo auténtico también se viste.</div>
    ${contact ? `<div style="font-family:${SANS};font-size:12px;color:${MUTED};margin-top:10px">${contact}</div>` : ''}
    ${marketing && c.links?.unsubscribe ? `<div style="font-family:${SANS};font-size:11px;color:${MUTED};margin-top:12px">¿No querés recibir ${marketing === 'promo' ? 'más promociones' : 'estos recordatorios'}? <a href="${e(c.links.unsubscribe)}" style="color:${MUTED}">Darte de baja</a></div>` : ''}
    ${marketing === 'promo' ? `<div style="font-family:${SANS};font-size:10px;line-height:1.5;color:${MUTED};margin-top:12px">${LEGAL_PROMO}</div>` : ''}
  </td></tr>
</table></td></tr></table></body></html>`;
}

const transferBox = (c) => box(`<b>Transferí ${money(c.order.total)}</b> (ya tiene el ${c.transfer.discount}% OFF)<br>
  ${[['Titular', c.transfer.holder], ['Banco', c.transfer.bank], ['CBU / CVU', c.transfer.cbu], ['Alias', c.transfer.alias]].filter((r) => r[1]).map(([k, v]) => `${k}: <b>${e(v)}</b>`).join('<br>')}`);

// ── "Lo que te probaste": textos editables ───────────────
// Variables: {nombre} {codigo} {descuento} {vence}
export const TRYON_MAIL_DEFAULTS = {
  subject: '{nombre}, ¿te acordás de lo que te probaste?',
  title: 'Lo que te probaste te está esperando.',
  intro: 'Hola {nombre}, vimos que te probaste estas prendas en el probador virtual. Te las dejamos acá por si querés volver a verlas.',
  discount: 'Para que te decidas, tenés {descuento} con el código {codigo}. Vale hasta el {vence}.',
  outro: 'Muchas tienen una o dos unidades por talle. Si tenés dudas con el talle, escribinos por WhatsApp.',
  button: 'Ver mis prendas',
};
const fillVars = (t, v) => String(t || '').replace(/\{(nombre|codigo|descuento|vence)\}/g, (m, k) => v[k] ?? '');
const para = (t) => e(t).split(/\n{2,}/).map((x) => p(x.replace(/\n/g, '<br>'))).join('');
/** Valores de las variables para el email del probador. */
export function tryonVars(c) {
  const k = c.tryon?.coupon;
  return { nombre: String(c.name || '').trim().split(/\s+/)[0] || '', codigo: k?.code || '', descuento: k ? (k.kind === 'percent' ? `${k.value}% OFF` : `${money(k.value)} de descuento`) : '', vence: k?.ends_label || '' };
}
function tryonItems(c) {
  const k = c.tryon.coupon;
  const rows = (c.tryon.items || []).map((i) => {
    const now = i.promo || i.price;
    const withCode = k ? (k.kind === 'percent' ? Math.round(now * (100 - k.value) / 100) : null) : null;
    return `<tr>
    <td width="92" style="padding:12px 14px 12px 0;vertical-align:top"><a href="${e(abs(c, i.url))}">${i.image ? `<img src="${e(abs(c, i.image))}" width="80" height="106" alt="" style="display:block;width:80px;height:106px;object-fit:cover;background:${SAND}">` : `<div style="width:80px;height:106px;background:${SAND}"></div>`}</a></td>
    <td style="padding:12px 0;vertical-align:top"><a href="${e(abs(c, i.url))}" style="font-family:${SERIF};font-size:18px;color:${INK};text-decoration:none">${e(i.name)}</a>
      <div style="font-family:${SANS};font-size:14px;color:${INK};margin-top:8px">${i.promo ? `<s style="color:${MUTED};font-size:12px">${money(i.price)}</s> ` : ''}${money(now)}</div>
      ${withCode ? `<div style="font-family:${SANS};font-size:13px;color:${OLIVE};margin-top:4px">Con tu código: <b>${money(withCode)}</b></div>` : ''}
      <a href="${e(abs(c, i.url))}" style="display:inline-block;margin-top:8px;font-family:${SANS};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${INK}">Ver la prenda</a></td></tr>`;
  }).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${SAND};border-bottom:1px solid ${SAND};margin:22px 0">${rows}</table>`;
}
function tryonHtml(c) {
  const T = { ...TRYON_MAIL_DEFAULTS, ...(c.texts || {}) }, v = tryonVars(c), k = c.tryon.coupon;
  const codeBox = k ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0"><tr><td align="center" style="background:${OLIVE};padding:22px 20px;color:${IVORY}">
      <div style="font-family:${SANS};font-size:10px;letter-spacing:4px">TU CÓDIGO</div>
      <div style="font-family:${SERIF};font-size:30px;letter-spacing:3px;margin:8px 0">${e(k.code)}</div>
      <div style="font-family:${SANS};font-size:13px;line-height:1.6">${e(fillVars(T.discount, v))}</div></td></tr></table>` : '';
  return layout(c, { preheader: k ? `${v.descuento} con el código ${k.code}` : 'Las prendas que te probaste.', title: e(fillVars(T.title, v)), marketing: true, body:
    para(fillVars(T.intro, v)) + codeBox + tryonItems(c) + (T.outro ? para(fillVars(T.outro, v)) : '') + button(c.links.tryon || c.links.shop, fillVars(T.button, v) || 'Ver mis prendas') });
}

// ── Promociones: las escribe el equipo en Panel → Promociones ──
// c.promo { subject, title, body, button, items[], coupon }   Variables: {nombre} {codigo} {descuento} {vence}
export function renderPromo(c) {
  const P = c.promo, v = tryonVars({ name: c.name, tryon: { coupon: P.coupon } });
  const fill = (t) => fillVars(t, v).replace(/ +([,.!?])/g, '$1').replace(/\s+,/g, ',');
  const code = P.coupon ? box(`<div style="text-align:center"><span style="font-size:10px;letter-spacing:4px;color:${MUTED}">TU CÓDIGO</span><br><b style="font-family:${SERIF};font-size:26px;letter-spacing:3px">${e(P.coupon.code)}</b><br>${e(v.descuento)}${v.vence ? ` · hasta el ${e(v.vence)}` : ''}</div>`) : '';
  const list = P.items?.length ? tryonItems({ ...c, tryon: { items: P.items, coupon: P.coupon } }) : '';
  const photo = P.image ? `<a href="${e(c.links.promo || c.links.shop)}" style="text-decoration:none"><img src="${e(abs(c, P.image))}" width="488" alt="${e(P.imageAlt || '')}" style="display:block;width:100%;max-width:488px;height:auto;border:0;margin:0 auto 24px;background:${SAND}"></a>` : '';
  const html = layout(c, { preheader: fill(P.body).split('\n')[0].slice(0, 120), title: e(fill(P.title)), marketing: 'promo', body:
    photo + para(fill(P.body)) + code + list + button(c.links.promo || c.links.shop, fill(P.button) || 'Ver la tienda') });
  return { subject: fill(P.subject).replace(/^[\s,]+/, ''), html };
}

// ── Catálogo de emails ───────────────────────────────────
// group: cuenta | pedido | pago | envio | recordatorio | equipo
export const TEMPLATES = {
  account_welcome: {
    label: 'Bienvenida', group: 'cuenta', to: 'Clienta', when: 'Al crear su cuenta.',
    subject: (c) => `Bienvenida a Samadhi, ${first(c.name)}`,
    html: (c) => layout(c, { preheader: 'Tu cuenta ya está lista.', title: 'Qué lindo que estés acá.', body:
      p(`Hola ${first(c.name)}, ya tenés tu cuenta en Samadhi Style. Desde ahí ves tus pedidos, seguís tus envíos y comprás más rápido.`) +
      (c.links.confirm ? button(c.links.confirm, 'Confirmar mi email') + small('Al confirmarlo ves también lo que compraste antes con este email. El link vence en 7 días.') : button(c.links.shop, 'Ver la colección')) }),
  },
  account_activate: {
    label: 'Activar la cuenta', group: 'cuenta', to: 'Clienta', when: 'Cuando una clienta que ya compró pide entrar por primera vez, o se lo mandás desde su ficha.',
    subject: () => 'Tu cuenta de Samadhi te está esperando',
    html: (c) => layout(c, { preheader: 'Elegí tu clave y entrá.', title: 'Tu cuenta ya está creada.', body:
      p(`Hola ${first(c.name)}, elegí tu clave para entrar. Ahí tenés tus compras y podés guardar tu foto para el probador virtual y tu cumpleaños.`) +
      button(c.links.reset, 'Elegir mi clave') + small(`El link sirve una sola vez y vence en ${c.linkHours > 1 ? `${c.linkHours} horas` : 'una hora'}. Si no lo pediste vos, ignorá este email.`) }),
  },
  account_confirm: {
    label: 'Confirmar el email', group: 'cuenta', to: 'Clienta', when: 'Cuando pide ver en su cuenta las compras que hizo antes de crearla.',
    subject: () => 'Confirmá tu email',
    html: (c) => layout(c, { preheader: 'Un paso y ves todas tus compras.', title: 'Confirmá que este email es tuyo.', body:
      p(`Hola ${first(c.name)}, tocá el botón y en tu cuenta aparecen todas las compras que hiciste con este email.`) +
      button(c.links.confirm, 'Confirmar mi email') + small('El link vence en 7 días. Si no creaste una cuenta en Samadhi Style, ignorá este email.') }),
  },
  password_reset: {
    label: 'Restablecer contraseña', group: 'cuenta', to: 'Clienta o equipo', when: 'Cuando alguien toca "Olvidé mi contraseña".',
    subject: () => 'Restablecé tu contraseña',
    html: (c) => layout(c, { preheader: 'El link sirve una sola vez.', title: 'Elegí una nueva contraseña.', body:
      p(`Hola ${first(c.name)}, recibimos un pedido para cambiar tu contraseña. Tocá el botón para elegir una nueva.`) +
      button(c.links.reset, 'Elegir contraseña') + small(`El link sirve una sola vez y vence en ${c.linkHours > 1 ? `${c.linkHours} horas` : 'una hora'}. Si no lo pediste vos, ignorá este email: tu contraseña no cambia.`) }),
  },
  order_received: {
    label: 'Pedido recibido', group: 'pedido', to: 'Clienta', when: 'Al confirmar la compra, antes de que se acredite el pago con Mercado Pago.',
    subject: (c) => `Recibimos tu pedido ${c.order.number}`,
    html: (c) => layout(c, { preheader: 'Te avisamos apenas Mercado Pago confirme el pago.', title: 'Recibimos tu pedido.', body:
      p(`Hola ${first(c.name)}, tu pedido <b>${e(c.order.number)}</b> está registrado. Apenas Mercado Pago confirme el pago te escribimos y empezamos a prepararlo.`) +
      items(c, c.order.items) + totals(c.order) + button(c.links.order, 'Ver mi pedido') +
      (c.links.account ? small(`Tu cuenta ya está creada con este email: <a href="${e(c.links.account)}" style="color:${OLIVE}">entrá a Mi cuenta</a> para ver tus compras y guardar tu foto del probador.`) : '') }),
  },
  transfer_instructions: {
    label: 'Datos para transferir', group: 'pago', to: 'Clienta', when: 'Al elegir transferencia en el checkout.',
    subject: (c) => `Datos para transferir · Pedido ${c.order.number}`,
    html: (c) => layout(c, { preheader: `Guardamos tus prendas ${c.transfer.hours} horas.`, title: 'Ya casi es tuyo.', body:
      p(`Hola ${first(c.name)}, reservamos tu pedido <b>${e(c.order.number)}</b>. Solo falta la transferencia.`) + transferBox(c) +
      p(`Cuando transfieras, subí el comprobante desde tu pedido con el botón de abajo${c.store.whatsapp ? `, o mandalo por WhatsApp al ${e(c.store.whatsapp)}` : ''}. Guardamos tus prendas ${c.transfer.hours} horas.`) +
      items(c, c.order.items) + button(c.links.order, 'Subir el comprobante') }),
  },
  payment_reminder: {
    label: 'Recordatorio de pago', group: 'recordatorio', to: 'Clienta', when: 'Si el pago con Mercado Pago sigue pendiente después del tiempo configurado.',
    subject: (c) => `Tu pedido ${c.order.number} te está esperando`,
    html: (c) => layout(c, { preheader: 'Todavía no se acreditó el pago.', title: 'Tus prendas te esperan.', body:
      p(`Hola ${first(c.name)}, vimos que el pago de tu pedido <b>${e(c.order.number)}</b> todavía no se acreditó. Si tuviste algún problema, podés intentarlo de nuevo desde acá.`) +
      items(c, c.order.items) + button(c.links.order, 'Completar el pago') + small('Si ya pagaste, ignorá este mensaje: a veces Mercado Pago tarda unos minutos en avisarnos.') }),
  },
  transfer_reminder: {
    label: 'Reserva por vencer', group: 'recordatorio', to: 'Clienta', when: 'Unas horas antes de que venza la reserva por transferencia.',
    subject: (c) => `Tu reserva vence pronto · Pedido ${c.order.number}`,
    html: (c) => layout(c, { preheader: 'Todavía no recibimos la transferencia.', title: 'Tu reserva vence pronto.', body:
      p(`Hola ${first(c.name)}, todavía no recibimos la transferencia de tu pedido <b>${e(c.order.number)}</b>. Si no llega, liberamos las prendas para que otra persona pueda llevarlas.`) +
      transferBox(c) + p('¿Ya transferiste? Subí el comprobante desde tu pedido y lo revisamos.') + button(c.links.order, 'Subir el comprobante') }),
  },
  payment_approved: {
    label: 'Pago acreditado', group: 'pago', to: 'Clienta', when: 'Cuando Mercado Pago aprueba el pago o el equipo marca la transferencia como recibida.',
    subject: (c) => `Recibimos tu pago · Pedido ${c.order.number}`,
    html: (c) => layout(c, { preheader: 'Ya estamos preparando tu pedido.', title: 'Gracias por ser parte de esta historia.', body:
      p(`Hola ${first(c.name)}, tu pago se acreditó y ya estamos preparando tu pedido <b>${e(c.order.number)}</b> con mucho cuidado.`) +
      items(c, c.order.items) + totals(c.order) +
      p(c.order.shippingMethod === 'retiro' ? 'Te avisamos cuando esté listo para retirar.' : 'Te avisamos cuando lo despachemos por Correo Argentino, con el número de seguimiento.') +
      button(c.links.order, 'Ver mi pedido') }),
  },
  payment_rejected: {
    label: 'Pago rechazado', group: 'pago', to: 'Clienta', when: 'Cuando Mercado Pago rechaza el pago.',
    subject: (c) => `No pudimos procesar el pago · Pedido ${c.order.number}`,
    html: (c) => layout(c, { preheader: 'Podés intentarlo de nuevo con otro medio.', title: 'El pago no se pudo completar.', body:
      p(`Hola ${first(c.name)}, Mercado Pago no aprobó el pago de tu pedido <b>${e(c.order.number)}</b>. Suele pasar por un dato de la tarjeta o por un límite del banco.`) +
      p('Tus prendas siguen reservadas un rato más: podés intentarlo con otra tarjeta o medio de pago.') + button(c.links.order, 'Intentar de nuevo') }),
  },
  order_preparing: {
    label: 'En preparación', group: 'envio', to: 'Clienta', when: 'Cuando el equipo pasa el pedido a preparación.',
    subject: (c) => `Estamos preparando tu pedido ${c.order.number}`,
    html: (c) => layout(c, { preheader: 'Lo estamos armando con mucho cuidado.', title: 'Tu pedido está en preparación.', body:
      p(`Hola ${first(c.name)}, estamos armando tu pedido <b>${e(c.order.number)}</b>. ${c.order.shippingMethod === 'retiro' ? 'Te avisamos cuando puedas pasar a buscarlo.' : 'En cuanto salga te mandamos el seguimiento.'}`) +
      items(c, c.order.items, { prices: false }) }),
  },
  order_shipped: {
    label: 'Pedido despachado', group: 'envio', to: 'Clienta', when: 'Cuando el pedido sale por Correo Argentino, si tiene número de seguimiento.',
    subject: (c) => `Tu pedido ${c.order.number} está en camino`,
    html: (c) => layout(c, { preheader: `Seguimiento de Correo Argentino ${c.tracking.number}.`, title: 'Tu pedido ya salió.', body:
      p(`Hola ${first(c.name)}, despachamos tu pedido <b>${e(c.order.number)}</b> por Correo Argentino.`) +
      box(`Número de envío: <b>${e(c.tracking.number)}</b><br>${e(c.order.shippingLabel)}`) +
      button(c.tracking.url, 'Seguir mi envío') + items(c, c.order.items, { prices: false }) }),
  },
  order_ready_pickup: {
    label: 'Listo para retirar', group: 'envio', to: 'Clienta', when: 'Cuando el pedido está listo en el local.',
    subject: (c) => `Tu pedido ${c.order.number} está listo para retirar`,
    html: (c) => layout(c, { preheader: 'Te esperamos.', title: 'Te esperamos.', body:
      p(`Hola ${first(c.name)}, tu pedido <b>${e(c.order.number)}</b> ya está listo.`) +
      box(`Retiralo en <b>${e(c.pickup.address || 'nuestro local')}</b>${c.pickup.hours ? `<br>${e(c.pickup.hours)}` : ''}<br>Traé tu DNI o el número de pedido.`) +
      items(c, c.order.items, { prices: false }) }),
  },
  pickup_reminder: {
    label: 'Recordatorio de retiro', group: 'recordatorio', to: 'Clienta', when: 'Si el pedido sigue sin retirar después de los días configurados.',
    subject: (c) => `Tu pedido ${c.order.number} te sigue esperando`,
    html: (c) => layout(c, { preheader: 'Pasá cuando quieras.', title: 'Tu pedido te sigue esperando.', body:
      p(`Hola ${first(c.name)}, tu pedido <b>${e(c.order.number)}</b> está listo desde hace unos días.`) +
      box(`Retiralo en <b>${e(c.pickup.address || 'nuestro local')}</b>${c.pickup.hours ? `<br>${e(c.pickup.hours)}` : ''}`) +
      p(`Si no podés venir, escribinos${c.store.whatsapp ? ` al ${e(c.store.whatsapp)}` : ''} y buscamos otra forma.`) }),
  },
  order_delivered: {
    label: 'Pedido entregado', group: 'envio', to: 'Clienta', when: 'Cuando el pedido figura entregado.',
    subject: () => '¿Llegó todo bien?',
    html: (c) => layout(c, { preheader: 'Nos encantaría saber cómo te quedó.', title: 'La moda también crea momentos.', body:
      p(`Hola ${first(c.name)}, tu pedido <b>${e(c.order.number)}</b> ya está con vos. Esperamos que lo disfrutes tanto como nosotras disfrutamos elegirlo.`) +
      p(`Si algo no te quedó como esperabas, escribinos${c.store.whatsapp ? ` al ${e(c.store.whatsapp)}` : ''} y lo resolvemos. Y si te sacás una foto, etiquetanos${c.store.instagram ? ` en @${e(String(c.store.instagram).replace('@', ''))}` : ''}.`) +
      button(c.links.shop, 'Ver novedades') }),
  },
  order_cancelled: {
    label: 'Pedido cancelado', group: 'pedido', to: 'Clienta', when: 'Cuando un pedido se cancela, por falta de pago o desde el panel.',
    subject: (c) => `Cancelamos tu pedido ${c.order.number}`,
    html: (c) => layout(c, { preheader: 'Las prendas volvieron a la tienda.', title: 'Tu pedido fue cancelado.', body:
      p(`Hola ${first(c.name)}, cancelamos tu pedido <b>${e(c.order.number)}</b>${c.reason ? ` ${e(c.reason)}` : ''}. Si fue un error o todavía lo querés, escribinos y vemos si quedan los talles.`) +
      button(c.links.shop, 'Volver a la tienda') }),
  },
  order_refunded: {
    label: 'Devolución realizada', group: 'pago', to: 'Clienta', when: 'Cuando el equipo devuelve el dinero de un pedido.',
    subject: (c) => `Devolvimos el pago de tu pedido ${c.order.number}`,
    html: (c) => layout(c, { preheader: 'Puede tardar unos días en verse en tu cuenta.', title: 'Hicimos la devolución.', body:
      p(`Hola ${first(c.name)}, devolvimos ${money(c.order.total)} del pedido <b>${e(c.order.number)}</b>.`) +
      small('Según tu medio de pago, puede tardar hasta 10 días hábiles en verse reflejado.') }),
  },
  cart_reminder_1: {
    label: 'Tenés un carrito esperándote', group: 'recordatorio', marketing: true, to: 'Clienta', when: 'Si deja prendas en la bolsa sin comprar: 1 hora después (primer aviso).',
    subject: (c) => `${first(c.name) ? first(c.name) + ', t' : 'T'}enés un carrito esperándote`,
    html: (c) => layout(c, { preheader: 'Guardamos tus prendas por si querés volver.', title: 'Tenés un carrito esperándote.', marketing: true, body:
      p(`Hola${c.name ? ' ' + first(c.name) : ''}, dejaste estas prendas en tu bolsa. Las guardamos para que sigas cuando quieras.`) +
      items(c, c.cart.items) + `<p style="margin:0;font-family:${SERIF};font-size:20px;text-align:right">${money(c.cart.total)}</p>` +
      button(c.links.cart, 'Volver a mi bolsa') + cartLink(c) + small('Pagás en hasta 3 cuotas sin interés o con 10% OFF por transferencia.') }),
  },
  cart_reminder_2: {
    label: 'Último aviso del carrito', group: 'recordatorio', marketing: true, to: 'Clienta', when: 'Si sigue sin comprar: 48 horas después de dejar la bolsa (último aviso).',
    subject: () => 'Tus prendas siguen en la bolsa (por ahora)',
    html: (c) => layout(c, { preheader: 'Algunas tienen pocas unidades.', title: 'Tus prendas siguen esperándote.', marketing: true, body:
      p(`Hola${c.name ? ' ' + first(c.name) : ''}, muchas de nuestras prendas tienen una o dos unidades por talle. Las tuyas siguen en la bolsa, pero no podemos guardarlas para siempre.`) +
      items(c, c.cart.items) + button(c.links.cart, 'Terminar mi compra') + cartLink(c) + small('Es el último recordatorio que te mandamos sobre esta bolsa.') }),
  },
  tryon_followup: {
    label: 'Lo que te probaste', group: 'recordatorio', marketing: true, to: 'Clienta', when: 'Lo mandás vos desde Panel → Probador → Quién se probó, con las prendas que eligió y, si querés, un código de descuento.',
    subject: (c) => fillVars({ ...TRYON_MAIL_DEFAULTS, ...(c.texts || {}) }.subject, tryonVars(c)),
    html: (c) => tryonHtml(c),
  },
  withdrawal_received: {
    label: 'Arrepentimiento recibido', group: 'pedido', to: 'Clienta', when: 'Cuando usa el Botón de arrepentimiento. Incluye el código del trámite.',
    subject: (c) => `Recibimos tu pedido de arrepentimiento · ${e(c.withdrawal.code)}`,
    html: (c) => layout(c, { preheader: `Código de trámite ${c.withdrawal.code}`, title: 'Recibimos tu pedido de arrepentimiento.', body:
      p(`Hola ${first(c.name)}, registramos tu pedido de arrepentimiento de la compra <b>${e(c.withdrawal.orderNumber)}</b>.`) +
      box(`<span style="font-size:12px;color:${MUTED}">Código de identificación del trámite</span><br><b style="font-family:${SERIF};font-size:22px;letter-spacing:.04em">${e(c.withdrawal.code)}</b>`) +
      p('En las próximas horas te escribimos para coordinar la devolución de las prendas, sin costo para vos. Cuando las recibamos, te devolvemos el total pagado, incluido el envío, por el mismo medio de pago.') +
      small(`Si tenés alguna duda, escribinos por WhatsApp al ${e(c.store.whatsapp)} con tu código de trámite.`) }),
  },
  staff_withdrawal: {
    label: 'Arrepentimiento de una clienta', group: 'equipo', to: 'Equipo', when: 'Cuando una clienta usa el Botón de arrepentimiento.',
    subject: (c) => `Arrepentimiento ${c.withdrawal.code} · pedido ${c.withdrawal.orderNumber}`,
    html: (c) => layout(c, { title: 'Pedido de arrepentimiento', body:
      p(`<b>${e(c.name)}</b> (${e(c.withdrawal.email)}) pidió arrepentirse de la compra <b>${e(c.withdrawal.orderNumber)}</b>.`) +
      (c.withdrawal.reason ? box(`<span style="color:${MUTED}">Motivo</span><br>${e(c.withdrawal.reason)}`) : '') +
      p(`Ya le mandamos el código <b>${e(c.withdrawal.code)}</b>. Coordiná la devolución y hacé el reintegro desde el panel.`) + button(c.links.panel, 'Ver el pedido') }),
  },
  staff_new_order: {
    label: 'Nuevo pedido pagado', group: 'equipo', to: 'Equipo', when: 'Cuando se acredita el pago de un pedido.',
    subject: (c) => `Nuevo pedido ${c.order.number} · ${money(c.order.total)}`,
    html: (c) => layout(c, { preheader: `${c.order.customerName} · ${c.order.shippingLabel}`, title: `Pedido ${e(c.order.number)}`, body:
      p(`<b>${e(c.order.customerName)}</b> · ${e(c.order.email || '')} · ${e(c.order.phone || '')}<br>${e(c.order.shippingLabel)} · ${c.order.paymentMethod === 'transferencia' ? 'Transferencia' : 'Mercado Pago'}`) +
      items(c, c.order.items) + totals(c.order) + button(c.links.panel, 'Abrir en el panel') }),
  },
  staff_transfer_pending: {
    label: 'Reserva por transferencia', group: 'equipo', to: 'Equipo', when: 'Cuando una clienta elige pagar por transferencia.',
    subject: (c) => `Reserva ${c.order.number} esperando transferencia · ${money(c.order.total)}`,
    html: (c) => layout(c, { preheader: 'Cuando llegue el comprobante, marcalo como pagado.', title: 'Nueva reserva por transferencia.', body:
      p(`<b>${e(c.order.customerName)}</b> reservó el pedido <b>${e(c.order.number)}</b> por ${money(c.order.total)}. Cuando llegue el comprobante, abrilo en el panel y tocá "Marcar como pagado".`) +
      items(c, c.order.items, { prices: false }) + button(c.links.panel, 'Abrir en el panel') }),
  },
  staff_receipt: {
    label: 'Comprobante recibido', group: 'equipo', to: 'Equipo', when: 'Cuando una clienta sube el comprobante de su transferencia.',
    subject: (c) => `Comprobante del pedido ${c.order.number} · ${money(c.order.total)}`,
    html: (c) => layout(c, { preheader: 'Revisalo y marcá el pedido como pagado.', title: 'Llegó un comprobante.', body:
      p(`<b>${e(c.order.customerName)}</b> subió el comprobante del pedido <b>${e(c.order.number)}</b> por ${money(c.order.total)}. Fijate que el dinero haya entrado en la cuenta y tocá "Marcar como pagado".`) +
      button(c.links.panel, 'Ver el comprobante') }),
  },
  staff_low_stock: {
    label: 'Stock bajo', group: 'equipo', to: 'Equipo', when: 'Cuando una venta deja una variante con 1 unidad o sin stock.',
    subject: (c) => `Stock bajo: ${c.lowStock.map((x) => x.name).slice(0, 2).join(', ')}${c.lowStock.length > 2 ? '…' : ''}`,
    html: (c) => layout(c, { preheader: 'Revisá si conviene reponer.', title: 'Quedan pocas unidades.', body:
      box(c.lowStock.map((x) => `<b>${e(x.name)}</b> · ${e(x.variant)} · ${x.stock === 0 ? 'agotado' : `queda ${x.stock}`}`).join('<br>')) + button(c.links.panel, 'Ver stock') }),
  },
};

export const GROUPS = { cuenta: 'Cuenta', pedido: 'Pedidos', pago: 'Pagos', envio: 'Envío y retiro', recordatorio: 'Recordatorios', equipo: 'Avisos al equipo' };

/** Contexto de ejemplo para la vista previa de cada plantilla en el panel. */
export function sampleContext(store, sample = {}) {
  const items = sample.items || [{ name: 'Vestido Ranya', variant_label: 'Negro · Talle M', qty: 1, unit_price: 125000, image: '' }];
  const subtotal = items.reduce((a, i) => a + i.unit_price * i.qty, 0);
  const order = { number: 'S-1042', subtotal, discount: 0, shippingCost: 10062, total: subtotal + 10062, shippingLabel: 'Correo Argentino a domicilio', shippingMethod: 'correo_domicilio', items, customerName: 'Lucía Fernández', email: 'lucia@ejemplo.com', phone: '221 555 0000', paymentMethod: 'mercadopago' };
  return {
    store, name: 'Lucía Fernández', order, reason: 'porque no se registró el pago a tiempo',
    links: { tryon: store.url, order: `${store.url}/pedido.html`, shop: store.url, cart: `${store.url}/?carrito=ejemplo`, reset: `${store.url}/?reset=ejemplo`, confirm: `${store.url}/?confirmar=ejemplo`, account: `${store.url}/?cuenta=1`, unsubscribe: `${store.url}/api/email/baja`, panel: `${store.url}/admin/` },
    transfer: { holder: 'Samadhi Style', bank: 'Banco', cbu: '0000000000000000000000', alias: 'SAMADHI.STYLE', hours: 48, discount: 10 },
    tracking: { number: '360000123456789', url: 'https://www.correoargentino.com.ar/formularios/e-commerce' },
    pickup: { address: 'Nuestro local', hours: 'Lunes a sábado de 10 a 19' },
    cart: { items, total: subtotal },
    tryon: { items: [{ name: 'Vestido Ranya', price: 125000, promo: null, image: '', url: '/' }, { name: 'Blazer Lola', price: 98000, promo: 88200, image: '', url: '/' }], coupon: { code: 'VOLVE-LUCIA', kind: 'percent', value: 10, ends_label: 'domingo 1 de noviembre' } },
    texts: sample.texts,
    withdrawal: { code: 'ARR-7K2M9Q', orderNumber: 'S-1042', email: 'lucia@ejemplo.com', reason: 'El talle me quedó grande.' },
    lowStock: [{ name: 'Vestido Ranya', variant: 'Negro · Talle M', stock: 1 }, { name: 'Wide Leg Black', variant: 'Talle 28', stock: 0 }],
  };
}

// ── Textos editables desde el panel ──────────────────────
// Cada email puede tener su asunto, título, texto principal, botón y nota final propios.
// Variables: {nombre} {pedido} {total} {tienda}
export const EDIT_VARS = { '{nombre}': 'Nombre de la clienta', '{pedido}': 'Número de pedido', '{total}': 'Total del pedido', '{tienda}': 'Nombre de la tienda' };
export const EDIT_FIELDS = ['subject', 'title', 'intro', 'button', 'note'];
const P_OPEN = `<p style="margin:0 0 14px;font-family:${SANS};font-size:15px;line-height:1.65;color:${INK}">`;
const SMALL_OPEN = `<p style="margin:14px 0 0;font-family:${SANS};font-size:12px;line-height:1.6;color:${MUTED}">`;
function varsOf(c) {
  return { '{nombre}': String(c.name || '').trim().split(/\s+/)[0] || '', '{pedido}': c.order?.number || '', '{total}': c.order ? money(c.order.total) : '', '{tienda}': c.store?.name || 'Samadhi Style' };
}
const fillV = (t, v) => String(t || '').replace(/\{(nombre|pedido|total|tienda)\}/g, (m) => v[m] ?? m);
const asHtml = (t) => e(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
/** Reemplaza la primera aparición de un bloque (párrafo, nota) por un texto nuevo. */
function swapFirst(html, open, inner) {
  const i = html.indexOf(open);
  if (i < 0) return html;
  const j = html.indexOf('</p>', i);
  return html.slice(0, i + open.length) + inner + html.slice(j);
}
export function render(key, c, custom = {}) {
  const t = TEMPLATES[key];
  if (!t) throw new Error(`No existe la plantilla ${key}`);
  const v = varsOf(c);
  const k = custom || {};
  const title = k.title?.trim() ? fillV(k.title, v) : null;
  let html = t.html(title ? { ...c, __title: asHtml(title) } : c);
  if (k.intro?.trim()) {
    // El texto principal puede tener varios párrafos (separados por una línea en blanco).
    const paras = fillV(k.intro, v).split(/\n{2,}/).map(asHtml);
    html = swapFirst(html, P_OPEN, paras.join(`</p>${P_OPEN}`));
  }
  if (k.button?.trim()) html = html.replace(/(<a [^>]*text-transform:uppercase">)([^<]*)(<\/a><\/td><\/tr><\/table>)/, (m, a, txt, z) => a + e(fillV(k.button, v)) + z);
  if (k.note !== undefined && k.note !== null && k.note !== '') html = html.includes(SMALL_OPEN) ? swapFirst(html, SMALL_OPEN, asHtml(fillV(k.note, v))) : html.replace(/(<tr><td style="padding:18px 36px 34px">)([\s\S]*?)(<\/td><\/tr>)/, (m, a, body, z) => a + body + SMALL_OPEN + asHtml(fillV(k.note, v)) + '</p>' + z);
  const subject = k.subject?.trim() ? fillV(k.subject, v) : t.subject(c);
  return { subject, html };
}
/** Textos originales de cada email (para mostrarlos como guía en el editor). */
export function defaultsOf(key, c) {
  const t = TEMPLATES[key];
  const html = t.html(c);
  const strip = (s) => s.replace(/<br>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
  const grab = (open) => { const i = html.indexOf(open); return i < 0 ? '' : strip(html.slice(i + open.length, html.indexOf('</p>', i))); };
  const title = (html.match(/font-style:italic;font-size:26px;line-height:1.25;color:#191816">([\s\S]*?)<\/div>/) || [])[1] || '';
  const button = (html.match(/text-transform:uppercase">([^<]*)<\/a><\/td><\/tr><\/table>/) || [])[1] || '';
  return { subject: t.subject(c), title: strip(title), intro: grab(P_OPEN), button: strip(button), note: grab(SMALL_OPEN), hasButton: !!button };
}
