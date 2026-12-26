// Lector de los CSV que exporta Tiendanube (clientas y ventas), con datos inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../admin/admin.js', import.meta.url), 'utf8');
const tnFileData = new Function(src.slice(src.indexOf('/** Lee un CSV de Tiendanube'), src.indexOf('function viewImport')) + '; return tnFileData;')();
const latin1 = (s) => { const b = Buffer.from(s, 'latin1'); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };

test('clientas: lee el archivo de Clientes → Exportar', () => {
  const csv = '"Nombre y Apellido";E-mail;Teléfono;Fecha;Marketing\n"Ana Pérez";ana@example.test;111;05/10/2016;Suscripto\n"Bea";bea@example.test;;06/10/2016;Desuscripto\n';
  const d = tnFileData(latin1(csv));
  assert.equal(d.kind, 'clientas');
  assert.deepEqual(d.customers[0], { email: 'ana@example.test', name: 'Ana Pérez', phone: '111', created_at: '2016-10-05T12:00:00-03:00', accepts_marketing: true });
  assert.equal(d.customers[1].accepts_marketing, false);
});

test('ventas: junta las filas de cada venta y traduce los estados', () => {
  const H = 'Número de orden;Email;Fecha;Estado de la orden;Estado del pago;Estado del envío;Subtotal de productos;Costo de envío;Total;Nombre del comprador;Medio de envío;Medio de pago;Cupón de descuento;Nombre del producto;Precio del producto;Cantidad del producto;Cantidad de cuotas';
  const csv = [H,
    '1001;ana@example.test;15/11/2026 18:27:04;Abierta;Recibido;Enviado;150000;8000;158000;Ana;Correo Argentino Clasico - Envio a domicilio;Mercado Pago;;VESTIDO SAMI (Beige, M);100000;1;3',
    '1001;ana@example.test;;;;;;;;;;;;LAZO CHIC (Negro);25000;2;',
    '1002;bea@example.test;02/10/2026 10:00:00;Abierta;Rechazado;No está empaquetado;60000;0;54000;Bea;Retiras en samadhi style;Transferencia o deposito bancario;MAMA10;SACO GRETTA (M);60000;1;'].join('\n');
  const d = tnFileData(latin1(csv));
  assert.equal(d.kind, 'ventas');
  assert.equal(d.orders.length, 2);
  const [a, b] = d.orders;
  assert.equal(a.products.length, 2);
  assert.equal(a.created_at, '2026-11-15T18:27:04-03:00');
  assert.deepEqual([a.payment.status, a.payment.gateway, a.payment.installments, a.fulfillment.status, a.fulfillment.preference.type], ['paid', 'mercado-pago', 3, 'shipped', 'delivery']);
  assert.deepEqual([b.payment.status, b.payment.gateway, b.fulfillment.preference.type, b.discounts.coupon.codes[0]], ['voided', 'offline', 'pickup', 'MAMA10']);
});

test('avisa si el archivo no es de Tiendanube', () => {
  assert.throws(() => tnFileData(latin1('a;b\n1;2\n')), /no parece/);
});
