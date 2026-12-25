// Promociones por email: a quiénes les llega, límite diario, bajas y que nadie la reciba dos veces.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(os.tmpdir(), 'samadhi-promos-'));
Object.assign(process.env, { DATA_DIR: dir, DB_FILE: path.join(dir, 'p.db'), RESEND_API_KEY: 're_prueba', SMTP_URL: '', PUBLIC_URL: 'https://tienda.test' });

let reply = () => 200;
const calls = [];
globalThis.fetch = async (url, o) => {
  const body = JSON.parse(o.body), status = reply(body, o.headers['Idempotency-Key']);
  if (status === 'corte') throw new Error('fetch failed');
  calls.push({ url, key: o.headers['Idempotency-Key'], body, status });
  return new Response(JSON.stringify(status === 200 ? { data: [].concat(body).map((_, i) => ({ id: 'e' + i })) } : { message: 'rechazado' }), { status });
};
const { run, get, all } = await import('../server/lib/db.js');
const promos = await import('../server/lib/promos.js');
const { sendTemplate, optOut, isOptedOut, savePromoChoice } = await import('../server/lib/mail.js');
const { importTiendanubeSales } = await import('../server/lib/import-ventas.js');

const T = { subject: '{nombre}, llegó la nueva colección', title: 'Nueva colección', body: 'Hola {nombre}, mirá lo nuevo.', button: 'Ver' };
const seed = (n, consent = 1, tag = 'c') => { for (let i = 0; i < n; i++) run('INSERT INTO customers(email, name, marketing_consent) VALUES(?,?,?)', `${tag}${i}@prueba.com`, `Clienta ${i}`, consent); };
const reset = () => { for (const t of ['promos', 'promo_recipients', 'customers', 'email_optouts', 'email_log']) run(`DELETE FROM ${t}`); calls.length = 0; reply = () => 200; promos.saveLimit(1000); };
const received = () => calls.filter((c) => c.status === 200).flatMap((c) => c.body.map((m) => m.to[0]));
const start = async (extra = {}) => { const p = promos.saveCampaign(null, { ...T, ...extra }); await promos.startCampaign(p.id, promos.audience(p).length); await promos.sendCampaigns(); return p.id; };
const settle = () => new Promise((r) => setTimeout(r, 30));

test('la importación guarda quién aceptó promociones', () => {
  reset();
  importTiendanubeSales({ customers: [{ email: 'si@prueba.com', name: 'Si', accepts_marketing: true }, { email: 'no@prueba.com', name: 'No', accepts_marketing: false }, { email: 'nose@prueba.com', name: 'Nose' }] });
  assert.deepEqual(promos.audience().map((x) => x.email), ['si@prueba.com']);
  assert.deepEqual(promos.audience({ include_unknown: 1 }).map((x) => x.email).sort(), ['nose@prueba.com', 'si@prueba.com']);
  optOut('si@prueba.com');
  assert.equal(promos.audience().length, 0);
});

test('sale en tandas, una sola vez por clienta, con baja y textos legales', async () => {
  reset(); seed(120);
  const id = await start(); await settle(); await promos.sendCampaigns(); await settle();
  assert.equal(received().length, 120);
  assert.equal(new Set(received()).size, 120);
  assert.equal(promos.campaign(id).status, 'enviada');
  const m = calls[0].body[0];
  assert.equal(m.subject, 'Clienta, llegó la nueva colección');
  assert.match(m.headers['List-Unsubscribe'], /^<https:\/\/tienda\.test\/api\/email\/baja\?e=/);
  assert.match(m.html, /Darte de baja/); assert.match(m.html, /Ley 25\.326/); assert.match(m.html, /Decreto 1558\/01/);
  await assert.rejects(promos.startCampaign(id, 120), /ya se envió/);
});

test('respeta el límite diario y a quien se da de baja en el medio', async () => {
  reset(); seed(30); promos.saveLimit(10);
  const id = await start(); await settle(); await promos.sendCampaigns();
  assert.equal(received().length, 10);
  assert.equal(promos.campaign(id).status, 'enviando');
  const next = get("SELECT email FROM promo_recipients WHERE status = 'pendiente' ORDER BY id LIMIT 1").email;
  optOut(next); promos.saveLimit(1000);
  await promos.sendCampaigns();
  assert.ok(!received().includes(next));
  assert.equal(received().length, 29);
  assert.equal(promos.campaign(id).counts.baja, 1);
});

test('una dirección mala no frena al resto', async () => {
  reset(); seed(20);
  reply = (b) => (b.some((m) => m.to[0] === 'c7@prueba.com') ? 422 : 200);
  const id = await start(); await settle(); await promos.sendCampaigns();
  assert.equal(received().length, 19);
  assert.deepEqual(promos.campaign(id).counts, { enviado: 19, error: 1 });
});

test('si Resend rechaza todo o la clave, se pausa y se puede retomar sin perder a nadie', async () => {
  for (const st of [422, 403]) {
    reset(); seed(8); reply = () => st;
    const id = await start(); await settle();
    assert.equal(promos.campaign(id).status, 'pausada');
    assert.deepEqual(promos.campaign(id).counts, { pendiente: 8 });
    reply = () => 200;
    await promos.startCampaign(id); await settle(); await promos.sendCampaigns();
    assert.equal(received().length, 8);
  }
});

test('si se corta, repite la misma tanda con la misma clave; si no coincide, no repite', async () => {
  reset(); seed(5); let key; reply = (b, k) => { key = k; return 'corte'; };
  const id = await start(); await settle();
  assert.deepEqual(promos.campaign(id).counts, { enviando: 5 });
  reply = () => 200;
  await promos.sendCampaigns();
  assert.equal(calls.length, 0); // todavía no pasaron 15 minutos
  run("UPDATE promo_recipients SET claimed_at = datetime('now', '-20 minutes')");
  await promos.sendCampaigns();
  assert.equal(calls[0].key, key); assert.equal(received().length, 5);

  reset(); seed(5); reply = () => 'corte';
  const id2 = await start(); await settle();
  run("UPDATE promo_recipients SET claimed_at = datetime('now', '-20 minutes')"); reply = () => 409;
  await promos.sendCampaigns();
  assert.deepEqual(promos.campaign(id2).counts, { incierto: 5 });
  assert.equal(promos.campaign(id2).status, 'enviada');
});

test('no arranca si cambió la cantidad y no deja editar lo que ya salió', async () => {
  reset(); seed(3);
  const p = promos.saveCampaign(null, T);
  await assert.rejects(promos.startCampaign(p.id, 2), /ahora son 3/);
  assert.equal(calls.length, 0);
  await promos.startCampaign(p.id, 3); await settle();
  assert.throws(() => promos.saveCampaign(p.id, T), /no se puede editar/);
});

test('sin el dato, el asunto avisa que es publicidad', () => {
  assert.match(promos.preview({ ...T, include_unknown: true }).subject, /^Publicidad · Lucía/);
  assert.doesNotMatch(promos.preview(T).subject, /Publicidad/);
});

test('la baja también vale para quien no tiene cuenta ni compras', async () => {
  reset(); optOut('Sola@prueba.com');
  assert.ok(isOptedOut('sola@prueba.com'));
  assert.equal(await sendTemplate('cart_reminder_1', 'sola@prueba.com', { cart: { items: [], total: 0 } }), 'dado de baja');
});

test('la casilla de la compra y el registro guarda la elección sin pisar un no ni una baja', () => {
  reset();
  const id = (email, consent) => Number(run('INSERT INTO customers(email, name, marketing_consent) VALUES(?,?,?)', email, 'X', consent).lastInsertRowid);
  const consent = (i) => get('SELECT marketing_consent AS c FROM customers WHERE id = ?', i).c;
  const nueva = id('nueva@prueba.com', null), destildo = id('destildo@prueba.com', 1), dijoNo = id('no@prueba.com', 0), baja = id('baja@prueba.com', null), sinDato = id('sindato@prueba.com', null);
  optOut('baja@prueba.com');
  savePromoChoice(nueva, true); savePromoChoice(destildo, false); savePromoChoice(dijoNo, true); savePromoChoice(baja, true); savePromoChoice(sinDato, undefined);
  assert.deepEqual([nueva, destildo, dijoNo, baja, sinDato].map(consent), [1, 0, 0, null, null]);
  assert.deepEqual(promos.audience().map((x) => x.email), ['nueva@prueba.com']);
});
