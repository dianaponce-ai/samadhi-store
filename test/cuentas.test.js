// Cuentas de las clientas: activación por email, privacidad de las compras viejas, foto, cumpleaños y cambio de clave.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const dir = mkdtempSync(path.join(tmpdir(), 'samadhi-cuentas-'));
Object.assign(process.env, { DATA_DIR: dir, PUBLIC_URL: 'http://localhost', ADMIN_EMAIL: 'admin@prueba.com', ADMIN_PASSWORD: 'clave-de-prueba-123', SESSION_SECRET: 'x'.repeat(64), MP_ACCESS_TOKEN: '', RESEND_API_KEY: '', SMTP_URL: '' });
let srv, B, db;
before(async () => {
  const { app } = await import('../server/app.js');
  db = await import('../server/lib/db.js');
  srv = app.listen(0); B = `http://localhost:${srv.address().port}`;
  const { importTiendanubeSales } = await import('../server/lib/import-ventas.js');
  importTiendanubeSales({
    customers: [{ email: 'vieja@prueba.com', name: 'Vieja Clienta' }, { email: 'otra@prueba.com', name: 'Otra Clienta' }],
    orders: [{ number: 500, created_at: '2024-03-01T12:00:00Z', status: 'closed', payment: { status: 'paid' }, subtotal: 1000, total: 1000, consumer: { email: 'vieja@prueba.com', first_name: 'Vieja' }, products: [{ title: 'Blusa', quantity: 1, unit_price: 1000 }] }],
  });
});
after(() => { srv?.close(); rmSync(dir, { recursive: true, force: true }); });

const call = async (p, method = 'GET', body, cookie, extra = {}) => {
  const r = await fetch(B + p, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.getSetCookie().map((c) => c.split(';')[0]).filter((c) => !c.endsWith('='));
  return { status: r.status, data: await r.json().catch(() => null), cookie: set.at(-1), headers: r.headers };
};
const lastToken = (kind) => db.get('SELECT * FROM password_resets WHERE kind = ? AND used = 0 ORDER BY user_id DESC LIMIT 1', kind)?.token;
const customer = (email) => db.get('SELECT * FROM customers WHERE email = ?', email);

test('registrarse con el email de una clienta existente no da acceso a sus compras', async () => {
  const r = await call('/api/auth/register', 'POST', { name: 'Intrusa Total', email: 'vieja@prueba.com', password: 'clave-de-intrusa' });
  assert.equal(r.data.type, 'activate');
  assert.equal(r.cookie, undefined, 'no abre sesión');
  assert.equal(customer('vieja@prueba.com').password_hash, null, 'no queda guardada esa clave');
  assert.equal(customer('vieja@prueba.com').name, 'Vieja Clienta');
  assert.equal((await call('/api/auth/login', 'POST', { email: 'vieja@prueba.com', password: 'clave-de-intrusa' })).status, 401);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM email_log WHERE template = 'account_activate' AND to_email = 'vieja@prueba.com'").n, 1);
});

test('la dueña activa la cuenta con el link y ve sus compras anteriores', async () => {
  const token = lastToken('customer');
  assert.equal((await call('/api/auth/reset', 'POST', { token, password: 'corta' })).status, 422);
  const r = await call('/api/auth/reset', 'POST', { token, password: 'mi-clave-propia' });
  assert.equal(r.data.type, 'customer');
  const mine = await call('/api/account/orders', 'GET', null, r.cookie);
  assert.deepEqual(mine.data.orders.map((o) => o.number), ['TN-500']);
  assert.equal(mine.data.needsConfirm, false);
  assert.equal((await call('/api/auth/reset', 'POST', { token, password: 'otra-clave-mas' })).status, 400, 'el link sirve una sola vez');
});

test('pedir muchos links seguidos manda un solo email', async () => {
  for (let i = 0; i < 3; i++) assert.equal((await call('/api/auth/forgot', 'POST', { email: 'otra@prueba.com' })).status, 200);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM email_log WHERE to_email = 'otra@prueba.com'").n, 1);
  const nadie = await call('/api/auth/forgot', 'POST', { email: 'nadie@prueba.com' });
  assert.equal(nadie.status, 200, 'responde igual si el email no existe');
});

test('cuenta creada con un email ajeno: no ve las compras de la dueña, ni siquiera si ella toca el link', async () => {
  const intrusa = await call('/api/auth/register', 'POST', { name: 'Intrusa Total', email: 'futura@prueba.com', password: 'clave-de-intrusa' });
  const id = customer('futura@prueba.com').id;
  db.run("INSERT INTO orders(number, token, customer_id, email, name, subtotal, total, shipping_method) VALUES('S-9', 'tok9', ?, 'futura@prueba.com', 'Futura', 10, 10, 'retiro')", id);
  const ve = await call('/api/account/orders', 'GET', null, intrusa.cookie);
  assert.equal(ve.data.orders.length, 0);
  assert.equal(ve.data.needsConfirm, true);
  // La dueña compra sin ingresar: sus datos no aparecen en la cuenta de la intrusa.
  const v = (await call('/api/catalog')).data.products.flatMap((p) => p.variants).find((x) => x.stock > 0);
  const co = await call('/api/checkout', 'POST', { items: [{ variant_id: v.id, qty: 1 }], customer: { name: 'Futura Real', email: 'futura@prueba.com', phone: '1155556666', dni: '30111222' }, shipping: { method: 'retiro' } });
  assert.equal(co.status, 200, JSON.stringify(co.data));
  assert.equal((await call('/api/auth/session', 'GET', null, intrusa.cookie)).data.customer.phone, '');
  assert.equal((await call('/api/account/orders', 'GET', null, intrusa.cookie)).data.orders.length, 0);
  const token = lastToken('confirm');
  assert.equal((await call('/api/auth/confirm', 'POST', { token })).data.choosePassword, true, 'sin la sesión de esa cuenta pide elegir clave');
  assert.equal(customer('futura@prueba.com').email_verified_at, null);
  const duena = await call('/api/auth/reset', 'POST', { token, password: 'clave-de-la-duena' });
  assert.equal((await call('/api/account/orders', 'GET', null, duena.cookie)).data.orders.length, 2);
  assert.equal((await call('/api/account/orders', 'GET', null, intrusa.cookie)).status, 401, 'la sesión de la intrusa se cierra');
});

test('confirmar el email desde la misma sesión muestra las compras anteriores', async () => {
  const r = await call('/api/auth/register', 'POST', { name: 'Nueva Clienta', email: 'nueva@prueba.com', password: 'clave-de-nueva' });
  assert.equal((await call('/api/auth/confirm', 'POST', { token: lastToken('confirm') }, r.cookie)).data.ok, true);
  assert.equal((await call('/api/auth/session', 'GET', null, r.cookie)).data.customer.verified, true);
});

test('foto y cumpleaños', async () => {
  const { cookie } = await call('/api/auth/login', 'POST', { email: 'vieja@prueba.com', password: 'mi-clave-propia' });
  const other = (await call('/api/auth/login', 'POST', { email: 'nueva@prueba.com', password: 'clave-de-nueva' })).cookie;
  const img = await sharp({ create: { width: 1500, height: 2000, channels: 3, background: '#c99' } }).withExif({ IFD0: { Copyright: 'dato-oculto' } }).jpeg().toBuffer();
  const photo = 'data:image/jpeg;base64,' + img.toString('base64');
  assert.equal((await call('/api/account/photo', 'PUT', { photo })).status, 401);
  assert.equal((await call('/api/account/photo', 'PUT', { photo: 'data:image/png;base64,aG9sYQ==' }, cookie)).status, 422);
  assert.equal((await call('/api/account/photo', 'PUT', { photo }, cookie)).status, 200);
  const g = await call('/api/account/photo', 'GET', null, cookie);
  assert.match(g.headers.get('cache-control'), /no-store/);
  const meta = await sharp(Buffer.from(g.data.photo.split(',')[1], 'base64')).metadata();
  assert.equal(meta.height <= 1296, true);
  assert.equal(meta.exif, undefined, 'sin datos ocultos');
  assert.equal((await call('/api/account/photo', 'GET', null, other)).status, 404, 'otra clienta no la ve');
  assert.equal((await call('/api/auth/session', 'GET', null, cookie)).data.customer.photo, g.data.at);
  assert.equal((await call('/api/account/photo', 'DELETE', {}, cookie)).status, 200);
  assert.equal((await call('/api/account/photo', 'GET', null, cookie)).status, 404);

  assert.equal((await call('/api/account/me', 'PUT', { name: 'Vieja Clienta', day: '31', month: '2' }, cookie)).status, 422);
  assert.equal((await call('/api/account/me', 'PUT', { name: 'Vieja Clienta', day: '9', month: '3' }, cookie)).status, 200);
  assert.equal((await call('/api/auth/session', 'GET', null, cookie)).data.customer.birthday, '03-09');
});

test('una persona del equipo recupera su clave desde el panel', async () => {
  const before = (await call('/api/auth/login', 'POST', { email: 'admin@prueba.com', password: 'clave-de-prueba-123' })).cookie;
  assert.equal((await call('/api/auth/forgot', 'POST', { email: 'admin@prueba.com' })).status, 200);
  const token = lastToken('staff');
  const { html } = db.get("SELECT html FROM email_log WHERE template = 'password_reset' AND to_email = 'admin@prueba.com' ORDER BY id DESC LIMIT 1");
  assert.ok(html.includes(`http://localhost/admin/?reset=${token}`), 'el link abre el panel');
  assert.equal((await call('/api/auth/reset', 'POST', { token, password: 'clave-de-prueba-456' })).data.type, 'staff');
  assert.equal((await call('/api/admin/me', 'GET', null, before)).status, 401, 'se cierran las sesiones abiertas');
  assert.equal((await call('/api/auth/reset', 'POST', { token, password: 'clave-de-prueba-789' })).status, 400, 'el link sirve una sola vez');
  assert.equal((await call('/api/auth/login', 'POST', { email: 'admin@prueba.com', password: 'clave-de-prueba-456' })).data.type, 'staff');
});

test('cambio de clave: la propia, la de una clienta y la de otro usuario del panel', async () => {
  const a = await call('/api/auth/login', 'POST', { email: 'vieja@prueba.com', password: 'mi-clave-propia' });
  const b = await call('/api/auth/login', 'POST', { email: 'vieja@prueba.com', password: 'mi-clave-propia' });
  const ch = await call('/api/account/password', 'POST', { current: 'mi-clave-propia', next: 'mi-clave-nueva-1' }, a.cookie);
  assert.equal((await call('/api/account/orders', 'GET', null, ch.cookie)).status, 200, 'este dispositivo sigue');
  assert.equal((await call('/api/account/orders', 'GET', null, b.cookie)).status, 401, 'los demás se cierran');

  const X = { 'x-samadhi-admin': '1' };
  const admin = (await call('/api/auth/login', 'POST', { email: 'admin@prueba.com', password: 'clave-de-prueba-456' })).cookie;
  await call('/api/admin/users', 'POST', { email: 'gerente@prueba.com', name: 'Gerente', role: 'manager', password: 'clave-gerente-1' }, admin, X);
  const ger = (await call('/api/auth/login', 'POST', { email: 'gerente@prueba.com', password: 'clave-gerente-1' })).cookie;
  const users = (await call('/api/admin/users', 'GET', null, admin)).data.users;
  const idG = users.find((u) => u.role === 'manager').id, idA = users.find((u) => u.role === 'admin').id;
  const idC = customer('vieja@prueba.com').id;
  assert.equal((await call(`/api/admin/users/${idA}/password`, 'PUT', { password: 'tomo-el-control' }, ger, X)).status, 403);
  assert.equal((await call(`/api/admin/customers/${idC}/password`, 'PUT', { password: 'tomo-el-control' }, ger, X)).status, 403);
  assert.equal((await call(`/api/admin/users/${idG}/password`, 'PUT', { password: 'corta' }, admin, X)).status, 422);
  assert.equal((await call(`/api/admin/users/${idG}/password`, 'PUT', { password: 'clave-gerente-2' }, admin, X)).status, 200);
  assert.equal((await call('/api/admin/me', 'GET', null, ger)).status, 401, 'se cierra la sesión anterior');
  assert.equal((await call('/api/auth/login', 'POST', { email: 'gerente@prueba.com', password: 'clave-gerente-2' })).status, 200);
  assert.equal((await call(`/api/admin/customers/${idC}/password`, 'PUT', { password: 'clave-del-local' }, admin, X)).status, 200);
  assert.equal((await call('/api/auth/login', 'POST', { email: 'vieja@prueba.com', password: 'clave-del-local' })).status, 200);
  const ficha = await call('/api/admin/customers/' + idC, 'GET', null, admin);
  assert.equal(ficha.data.active, true);
  assert.equal(ficha.data.birthday, '03-09');
  assert.equal(ficha.data.password_hash, undefined);
});
