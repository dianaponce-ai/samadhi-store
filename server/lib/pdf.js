// PDF mínimo, sin dependencias, para el rótulo del envío.
// Las fuentes usan WinAnsi: salen bien la ñ y las tildes; el resto de los símbolos se saca.
const latin = (s) => String(s ?? '').normalize('NFC').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7e\xa1-\xff]/g, '');
const esc = (s) => latin(s).replace(/[\\()]/g, (c) => '\\' + c);

function simplePdf(lines, { width = 288, height = 432, draw = '' } = {}) {
  // lines: [{ text, size, x, y, bold }] · draw: líneas y recuadros en operadores PDF
  const content = `${draw}\n` + lines
    .map((l) => `BT /${l.bold ? 'F2' : 'F1'} ${l.size || 10} Tf ${l.x} ${l.y} Td (${esc(l.text)}) Tj ET`)
    .join('\n');
  const objs = [];
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>`);
  objs.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  offsets.forEach((o) => { out += String(o).padStart(10, '0') + ' 00000 n \n'; });
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

// Corta un texto en renglones que entren en el ancho. 0.56 es el ancho medio de una letra de Helvetica en negrita.
function wrap(text, size, width, max = 3) {
  const chars = Math.floor(width / (size * 0.56));
  const out = [''];
  for (let w of latin(text).split(/\s+/).filter(Boolean)) {
    while (w.length > chars) { if (out.at(-1)) out.push(''); out[out.length - 1] = w.slice(0, chars); w = w.slice(chars); out.push(''); }
    if (out.at(-1) && out.at(-1).length + w.length + 1 > chars) out.push(w); else out[out.length - 1] = `${out.at(-1)} ${w}`.trim();
  }
  return out.filter(Boolean).slice(0, max);
}

/** Rótulo de 10 × 15 cm con destinataria y remitente. No reemplaza al rótulo con código de barras de MiCorreo. */
export function makeLabelPdf(order, { origin = {}, sender = {}, store = {}, pickupAddress = '', kilos = 0 } = {}) {
  const a = JSON.parse(order.shipping_address || '{}');
  const sucursal = /_sucursal$/.test(order.shipping_method);
  const L = [], W = 288, M = 18;
  let y = 408, draw = '';
  const put = (text, size, { bold = false, gap = 4, max = 2, x = M } = {}) => { for (const t of wrap(text, size, W - M - x, max)) { L.push({ text: t, size, x, y, bold }); y -= size + gap; } };
  const rule = () => { draw += `0.8 w ${M} ${y + 6} m ${W - M} ${y + 6} l S\n`; y -= 12; };

  put('CORREO ARGENTINO', 15, { bold: true });
  put(`${sucursal ? 'Entrega en sucursal' : 'Entrega a domicilio'} · Pedido ${order.number}`, 9);
  rule();
  put('DESTINATARIO', 8, { bold: true, gap: 14 });
  put(order.name, 17, { bold: true });
  if (sucursal) put(`Retira en sucursal ${order.shipping_branch}`, 13);
  else {
    put([a.calle, a.numero].filter(Boolean).join(' '), 14, { max: 3 });
    const dto = [a.piso && `Piso ${a.piso}`, a.depto && `Depto ${a.depto}`].filter(Boolean).join(' · ');
    if (dto) put(dto, 13);
    if (a.referencia) put(a.referencia, 9, { gap: 9 });
  }
  put([a.localidad, a.provincia].filter(Boolean).join(', '), 13);
  y -= 16;
  draw += `1.5 w ${M} ${y - 8} 118 34 re S\n`;
  L.push({ text: `CP ${a.cp || ''}`, size: 24, x: M + 9, y, bold: true });
  y -= 26;
  put([order.phone && `Tel. ${order.phone}`, order.dni && `DNI ${order.dni}`].filter(Boolean).join('   '), 11);
  y -= 2;
  rule();
  put('REMITENTE', 8, { bold: true, gap: 6 });
  put(sender.nombreCompleto || store.name || 'Samadhi Style', 11, { bold: true });
  put(origin.calle ? `${origin.calle} ${origin.numero}` : pickupAddress, 10);
  put([origin.codigoPostal && `CP ${origin.codigoPostal}`, origin.localidad].filter(Boolean).join(' '), 10);
  put(sender.telefono || store.whatsapp ? `Tel. ${sender.telefono || store.whatsapp}` : '', 10);
  if (kilos) L.push({ text: `Peso para cotizar: ${String(Math.round(kilos * 100) / 100).replace('.', ',')} kg`, size: 8, x: M, y: 30 });
  if (order.andreani_number) L.push({ text: `Seguimiento: ${order.andreani_number}`, size: 9, x: M, y: 18, bold: true });
  return simplePdf(L, { draw });
}
