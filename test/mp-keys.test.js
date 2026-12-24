// Claves de Mercado Pago cargadas desde el panel, con un Mercado Pago simulado.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const dir = mkdtempSync(path.join(tmpdir(), 'samadhi-mp-'));
Object.assign(process.env, { DATA_DIR: dir, PUBLIC_URL: 'https://tienda.test', SESSION_SECRET: 'x'.repeat(64), MP_ACCESS_TOKEN: '', MP_WEBHOOK_SECRET: '', ADMIN_EMAIL: 'test@samadhi.local', ADMIN_PASSWORD: 'clave-de-prueba-123' });

const TOKEN = 'APP_USR-1234567890-122412-abcdef0123456789-998877', SECRET = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const real = globalThis.fetch;
let pref, auth;
globalThis.fetch = async (u, o) => {
  if (!String(u).startsWith('https://api.mercadopago.com')) return real(u, o);
  auth = o.headers.Authorization;
  if (String(u).endsWith('/users/me')) {
    if (auth === `Bearer ${TOKEN}`) return Response.json({ id: 1, nickname: 'SAMADHI', site_id: 'MLA', tags: ['normal'] });
    if (auth.includes('prueba')) return Response.json({ id: 2, nickname: 'TESTUSER', site_id: 'MLA', tags: ['test_user'] });
    return Response.json({ message: 'invalid access token' }, { status: 401 });
  }
  pref = JSON.parse(o.body);
  return Response.json({ id: 'p1', init_point: 'https://mp.test/pagar' });
};
const { app } = await import('../server/app.js');
const { get, run } = await import('../server/lib/db.js');
const { createAdmin } = await import('../server/lib/auth.js');
const srv = app.listen(0);
await new Promise((r) => srv.on('listening', r));
const B = `http://localhost:${srv.address().port}`;
after(() => { srv.closeAllConnections(); srv.close(); rmSync(dir, { recursive: true, force: true }); });

const call = async (p, method = 'GET', body, headers = {}) => {
  const r = await real(B + p, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  return { status: r.status, text, data: JSON.parse(text), headers: r.headers };
};
const login = async (email) => ({ cookie: (await call('/api/admin/login', 'POST', { email, password: 'clave-de-prueba-123' })).headers.get('set-cookie').split(';')[0], 'x-samadhi-admin': '1' });
const URL_KEYS = '/api/admin/integrations/mercadopago';

test('claves de Mercado Pago desde el panel', async () => {
  const H = await login('test@samadhi.local');
  createAdmin('gerente@samadhi.local', 'clave-de-prueba-123', 'Gerente', 'manager');
  const M = await login('gerente@samadhi.local');

  // Sólo administración.
  assert.equal((await call(URL_KEYS, 'PUT', { accessToken: TOKEN })).status, 401);
  assert.equal((await call(URL_KEYS, 'PUT', { accessToken: TOKEN }, M)).status, 403);
  assert.equal((await call(URL_KEYS, 'DELETE', undefined, M)).status, 403);

  // Lo que está mal no se guarda.
  for (const b of [{}, { accessToken: 'cualquiera' }, { accessToken: 'APP_USR-no-existe-0000000000000' }, { accessToken: 'APP_USR-prueba-0000000000000000' }, { webhookSecret: TOKEN }]) {
    assert.equal((await call(URL_KEYS, 'PUT', b, H)).status, 422, JSON.stringify(b));
  }
  assert.equal((await call('/api/admin/settings', 'GET', undefined, H)).data.integrations.mercadopago, 'prueba');

  // Se guardan, y ni la respuesta ni la base las muestran.
  const ok = await call(URL_KEYS, 'PUT', { accessToken: ` ${TOKEN} ` }, H);
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.data.account, 'SAMADHI');
  assert.equal((await call(URL_KEYS, 'PUT', { webhookSecret: SECRET }, H)).data.account, 'SAMADHI'); // de a una, sin pisar la otra
  const st = await call('/api/admin/settings', 'GET', undefined, H);
  assert.equal(st.data.integrations.mercadopago, 'conectado');
  assert.equal(st.data.integrations.webhookSecret, true);
  const row = get("SELECT value FROM settings WHERE key = '_mp_keys'").value;
  for (const t of [ok.text, st.text, row, (await call('/api/catalog')).text]) { assert.ok(!t.includes(TOKEN)); assert.ok(!t.includes(SECRET)); }

  // La compra usa la clave del panel y el aviso exige la firma.
  const v = (await call('/api/catalog')).data.products.flatMap((p) => p.variants).find((x) => x.stock > 0);
  const co = await call('/api/checkout', 'POST', { items: [{ variant_id: v.id, qty: 1 }], customer: { name: 'Ana Prueba', email: 'ana@prueba.com', phone: '2215046554', dni: '30111222' }, shipping: { method: 'retiro' } });
  assert.equal(co.data.payUrl, 'https://mp.test/pagar', co.text);
  assert.equal(auth, `Bearer ${TOKEN}`);
  assert.equal(pref.notification_url, 'https://tienda.test/api/webhooks/mercadopago');
  assert.equal((await call('/api/webhooks/mercadopago?data.id=1&type=x', 'POST', {})).status, 401);
  const ts = String(Date.now());
  const v1 = crypto.createHmac('sha256', SECRET).update(`id:1;request-id:r;ts:${ts};`).digest('hex');
  assert.equal((await call('/api/webhooks/mercadopago?data.id=1&type=x', 'POST', {}, { 'x-request-id': 'r', 'x-signature': `ts=${ts},v1=${v1}` })).status, 200);
  assert.equal((await call('/api/dev/mock-payment', 'POST', { token: co.data.token })).status, 404);

  // Si ya no se puede leer, lo avisa y no rompe el panel.
  run("UPDATE settings SET value = REPLACE(value, 'accessToken\":\"', 'accessToken\":\"AAAA') WHERE key = '_mp_keys'");
  const bad = (await call('/api/admin/settings', 'GET', undefined, H)).data.integrations;
  assert.equal(bad.mercadopago, 'prueba');
  assert.equal(bad.mpKeys.accessToken.unreadable, true);

  assert.equal((await call(URL_KEYS, 'DELETE', undefined, H)).data.webhookSecret.set, false);
});
