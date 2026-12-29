// En Vercel los emails que se disparan sin esperar tienen que quedar registrados con waitUntil.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(os.tmpdir(), 'samadhi-mail-'));
Object.assign(process.env, { DATA_DIR: dir, DB_FILE: path.join(dir, 'mail.db'), RESEND_API_KEY: 're_prueba', SMTP_URL: '', STORE_NOTIFY_EMAIL: '' });

const pending = [];
globalThis[Symbol.for('@vercel/request-context')] = { get: () => ({ waitUntil: (p) => pending.push(p) }) };
const sent = [], bodies = [];
globalThis.fetch = async (url, opts) => {
  assert.equal(url, 'https://api.resend.com/emails');
  await new Promise((r) => setTimeout(r, 50));
  bodies.push(JSON.parse(opts.body)); sent.push(bodies.at(-1).to[0]);
  return new Response('{"id":"x"}', { status: 200 });
};
const { sendTemplate, notifyStaff } = await import('../server/lib/mail.js');
const { setSetting, all } = await import('../server/lib/db.js');

test('un email sin await queda en waitUntil hasta que sale', async () => {
  sendTemplate('account_welcome', 'ana@prueba.com', { name: 'Ana' });
  assert.equal(pending.length, 1);
  assert.equal(sent.length, 0);
  await pending[0];
  assert.deepEqual(sent, ['ana@prueba.com']);
  assert.equal(all('SELECT status FROM email_log').at(-1).status, 'enviado');
});

test('el aviso al equipo cubre a todas las direcciones con una sola promesa', async () => {
  setSetting('emails', { staffEmails: 'uno@prueba.com, dos@prueba.com' });
  pending.length = 0; sent.length = 0;
  notifyStaff('staff_low_stock', { lowStock: [{ name: 'Blusa', label: 'M', stock: 1 }], links: {} });
  const whole = pending.at(-1); // la de notifyStaff se registra después de la del primer envío
  await whole;
  assert.deepEqual(sent, ['uno@prueba.com', 'dos@prueba.com']);
  assert.equal(bodies.at(-1).reply_to, undefined);
  // Si una clienta responde, le llega a la primera casilla del equipo.
  await sendTemplate('account_welcome', 'ana@prueba.com', { name: 'Ana' });
  assert.equal(bodies.at(-1).reply_to, 'uno@prueba.com');
});

test('EMAILS_SOLO_A: una copia de prueba no le escribe a nadie más', async () => {
  const { resendBatch } = await import('../server/integrations/resend.js');
  process.env.EMAILS_SOLO_A = 'Di@prueba.com';
  try {
    const antes = sent.length;
    assert.match(await sendTemplate('account_welcome', 'clienta@prueba.com', { name: 'Ana' }), /^error: Copia de prueba/);
    await assert.rejects(resendBatch({ apiKey: 'x', emails: [{ to: ['di@prueba.com'] }, { to: ['clienta@prueba.com'] }], idempotencyKey: 'k' }), /Copia de prueba/);
    assert.equal(sent.length, antes);
    assert.equal(await sendTemplate('account_welcome', 'di@prueba.com', { name: 'Di' }), 'enviado');
    assert.equal(sent.length, antes + 1);
  } finally { delete process.env.EMAILS_SOLO_A; }
});
