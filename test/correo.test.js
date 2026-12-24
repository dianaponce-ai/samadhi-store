// Correo Argentino: lista de precios, claves de MiCorreo y cotización en vivo, con una API simulada.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'samadhi-correo-'));
Object.assign(process.env, { DATA_DIR: dir, PUBLIC_URL: 'https://tienda.test', SESSION_SECRET: 'x'.repeat(64), MP_ACCESS_TOKEN: '', ADMIN_EMAIL: 'test@samadhi.local', ADMIN_PASSWORD: 'clave-de-prueba-123' });

const API = 'https://api.correoargentino.com.ar/micorreo/v1';
const real = globalThis.fetch;
let down = false, imported = [];
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (!u.startsWith(API)) return real(u, o);
  if (down) throw new Error('fetch failed');
  const p = u.slice(API.length), body = o.body ? JSON.parse(o.body) : null;
  if (p === '/token') return o.headers.Authorization === `Basic ${Buffer.from('tienda:secreta').toString('base64')}` ? Response.json({ token: 'jwt' }) : Response.json({ code: '401', message: 'Unauthorized' }, { status: 401 });
  assert.equal(o.headers.Authorization, 'Bearer jwt');
  if (p === '/users/validate') return body.password === 'web' ? Response.json({ customerId: '0000550137' }) : Response.json({ code: '404', message: 'Usuario no valido o inexistente' }, { status: 404 });
  if (p === '/rates') return Response.json({ rates: [{ deliveredType: 'D', productType: 'EP', price: 20000 }, { deliveredType: 'D', productType: 'CP', price: 12345.2 }, { deliveredType: 'S', productType: 'CP', price: 8000 }] });
  if (p.startsWith('/agencies')) return Response.json([['B0001', '7600'], ['B0107', '1900']].map(([code, postalCode]) => ({ code, name: `Suc ${code}`, status: 'ACTIVE', services: { pickupAvailability: true }, location: { address: { streetName: 'Calle', streetNumber: '1', city: 'X', postalCode } } })));
  if (p === '/shipping/import') { imported.push(body); return Response.json({ createdAt: 'hoy' }); }
  throw new Error('ruta no simulada ' + p);
};

const { app } = await import('../server/app.js');
const { get, run } = await import('../server/lib/db.js');
const { createAdmin } = await import('../server/lib/auth.js');
const { provinciaDe, paquete, tarifa } = await import('../server/lib/correo-tarifas.js');
const srv = app.listen(0);
await new Promise((r) => srv.on('listening', r));
const B = `http://localhost:${srv.address().port}`;
if (!get('SELECT id FROM admin_users LIMIT 1')) createAdmin('test@samadhi.local', 'clave-de-prueba-123');
after(() => { srv.closeAllConnections(); srv.close(); rmSync(dir, { recursive: true, force: true }); });

const login = await real(`${B}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'test@samadhi.local', password: 'clave-de-prueba-123' }) });
const H = { 'Content-Type': 'application/json', 'x-samadhi-admin': '1', cookie: login.headers.get('set-cookie')?.split(';')[0] };
const call = async (method, p, body) => { const r = await real(B + p, { method, headers: H, body: body && JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => null) }; };
const cat = (await call('GET', '/api/catalog')).data;
const v = cat.products.flatMap((p) => p.variants).find((x) => x.stock > 3);
const vestido = { qty: 1, unit_price: 50000, weight_kg: 0.5, height_cm: 10, width_cm: 30, depth_cm: 30 };

test('provincia de cada código postal', () => {
  for (const [cp, l] of [['1000', 'C'], ['1425', 'C'], ['1900', 'B'], ['2000', 'S'], ['5000', 'X'], ['5500', 'M'], ['4600', 'Y'], ['4530', 'A'], ['9410', 'V'], ['9000', 'U'], ['3400', 'W'], ['0999', ''], ['9999', ''], ['abc', '']]) assert.equal(provinciaDe(cp), l, cp);
});

test('la lista cobra por peso real o volumétrico, y corrige medidas imposibles', () => {
  const t = (cp, items, kind = 'domicilio', ajuste) => tarifa({ cp, kind, paquete: paquete(items), ajuste });
  assert.equal(t('1617', [vestido]), 11161); // 10×30×30 = 1,5 kg volumétricos: escalón de 2 kg
  assert.equal(t('5000', [{ ...vestido, qty: 2 }]), 11785); // 3 kg justos
  assert.equal(t('4600', [{ ...vestido, height_cm: 2 }]), 11020);
  assert.equal(t('4530', [{ ...vestido, weight_kg: 0.005, height_cm: 0.05, width_cm: 0.3, depth_cm: 0.3 }]), 11894); // vale como una prenda común
  assert.equal(t('1900', [{ ...vestido, height_cm: 2 }], 'sucursal'), 6869);
  assert.equal(t('1900', [{ ...vestido, height_cm: 2 }], 'domicilio', 10), 11069);
  assert.throws(() => t('9999', [vestido]), /código postal/);
  assert.throws(() => t('1900', [{ ...vestido, qty: 40 }]), /WhatsApp/);
});

const quote = (cp = '1900') => call('POST', '/api/shipping/quote', { cp, items: [{ variant_id: v.id, qty: 1 }] });

test('sin claves cotiza con la lista y no ofrece sucursal', async () => {
  const { data } = await quote();
  assert.deepEqual(data.options.map((o) => o.method), ['correo_domicilio', 'retiro']);
  assert.ok(data.options[0].cost >= 10062);
  assert.match((await quote('9999')).data.options[0].error, /código postal/);
});

test('las claves se comprueban, se guardan cifradas y no vuelven al navegador', async () => {
  assert.match((await call('PUT', '/api/admin/integrations/correo', { apiUser: 'tienda', apiPassword: 'mala', customerId: '1' })).data.error, /rechazó/);
  assert.match((await call('PUT', '/api/admin/integrations/correo', { apiUser: 'tienda', apiPassword: 'secreta', email: 'a@b.com', password: 'no' })).data.error, /no valido/);
  const ok = await call('PUT', '/api/admin/integrations/correo', { apiUser: 'tienda', apiPassword: 'secreta', email: 'a@b.com', password: 'web' });
  assert.equal(ok.data.customerId, '0000550137');
  assert.equal(ok.data.connected, true);
  assert.ok(!get("SELECT value FROM settings WHERE key = '_correo_keys'").value.includes('secreta'));
  assert.ok(!JSON.stringify((await call('GET', '/api/admin/settings')).data).includes('secreta'));
});

test('con claves cotiza en vivo, trae sucursales y vuelve a la lista si MiCorreo no responde', async () => {
  const { data } = await quote();
  assert.deepEqual(data.options.map((o) => [o.method, o.cost]), [['correo_domicilio', 12346], ['correo_sucursal', 8000], ['retiro', 0]]);
  assert.equal((await call('GET', '/api/shipping/branches?cp=1900')).data.branches[0].id, 'B0107');
  down = true;
  const plan = (await quote()).data.options[0];
  assert.ok(plan.cost >= 10062 && plan.cost !== 12346);
  down = false;
});

test('del pedido al rótulo, MiCorreo y el seguimiento', async () => {
  const co = await call('POST', '/api/checkout', { items: [{ variant_id: v.id, qty: 1 }], payment: 'transferencia', customer: { name: 'Begoña Muñoz', email: 'b@prueba.com', phone: '2215550000', dni: '30111222' },
    shipping: { method: 'correo_domicilio', cp: '1900', calle: 'Calle 50', numero: '712', piso: '3', localidad: 'La Plata', provincia: 'Buenos Aires' } });
  assert.equal(co.status, 200, JSON.stringify(co.data));
  const o = get('SELECT * FROM orders WHERE token = ?', co.data.token);
  assert.equal(o.shipping_cost, 12346);
  assert.equal((await call('POST', `/api/admin/orders/${o.id}/shipment`)).status, 400); // sin pagar
  run("UPDATE orders SET status = 'paid' WHERE id = ?", o.id);
  assert.equal((await call('POST', `/api/admin/orders/${o.id}/shipment`)).status, 200);
  assert.equal((await call('POST', `/api/admin/orders/${o.id}/shipment`)).status, 400); // no se carga dos veces
  assert.equal(imported.length, 1);
  assert.equal(imported[0].shipping.address.provinceCode, 'B');
  assert.equal(imported[0].extOrderId, o.number);
  const pdf = Buffer.from(await (await real(`${B}/api/admin/orders/${o.id}/label`, { headers: H })).arrayBuffer()).toString('latin1');
  assert.match(pdf, /Begoña Muñoz/);
  assert.match(pdf, /CP 1900/);
  await call('POST', `/api/admin/orders/${o.id}/tracking`, { number: '0000 1234 5678' });
  const pub = (await call('GET', `/api/orders/${co.data.token}`)).data;
  assert.equal(pub.trackingNumber, '000012345678');
  assert.match(pub.trackingUrl, /correoargentino/);
});
