// Probador con Gemini: la foto tiene que venir en la misma respuesta (en Vercel no se puede dejar trabajo de fondo).
// Google se reemplaza por una respuesta fija: no gasta crédito.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';

const dir = mkdtempSync(path.join(tmpdir(), 'samadhi-gemini-'));
const PORT = 3950 + Math.floor(Math.random() * 40);
const B = `http://localhost:${PORT}`;
const fake = path.join(dir, 'google-falso.mjs');
writeFileSync(fake, `const real = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  if (!String(u).includes('generativelanguage.googleapis.com')) return /^https?:/.test(String(u)) ? new Response(Buffer.from('RIFF0000WEBP'), { headers: { 'content-type': 'image/webp' } }) : real(u, o);
  await new Promise((ok) => setTimeout(ok, 600));
  if (o.body.includes('Rk9UTy1NQUxB')) return Response.json({ promptFeedback: { blockReason: 'SAFETY' } });
  return Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'TElTVE8=' } }] } }] });
};`);
const env = { ...process.env, DATA_DIR: dir, PORT: String(PORT), PUBLIC_URL: B, ADMIN_EMAIL: 'test@samadhi.local', ADMIN_PASSWORD: 'clave-de-prueba-123', SESSION_SECRET: 'x'.repeat(64), GEMINI_API_KEY: 'clave-falsa' };
let srv;
before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', pathToFileURL(fake).href, 'server/index.js'], { env, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { await fetch(B + '/api/catalog'); return; } catch { await new Promise((r) => setTimeout(r, 200)); } }
});
after(() => { srv?.kill(); rmSync(dir, { recursive: true, force: true }); });
const json = async (p, { headers, body, method } = {}) => { const r = await fetch(B + p, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => null), cookie: r.headers.get('set-cookie')?.split(';')[0] }; };

test('probador con Gemini: devuelve la foto en el mismo pedido y mide la IA aparte', async () => {
  const cat = (await json('/api/catalog')).data;
  assert.equal(cat.tryon.engine, 'gemini');
  const reg = await json('/api/auth/register', { method: 'POST', body: { name: 'Paula Probador', email: 'paula@prueba.com', password: 'una-clave-larga' } });
  const headers = { cookie: reg.cookie };
  const productId = cat.products.find((p) => p.images.length).id;
  const ok = await json('/api/tryon', { method: 'POST', headers, body: { productId, photo: 'data:image/jpeg;base64,Rk9UTw==', photoSize: [3, 4] } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.status, 'completed');
  assert.equal(ok.data.image, 'data:image/png;base64,TElTVE8=');
  assert.ok(ok.data.log);
  const bad = await json('/api/tryon', { method: 'POST', headers, body: { productId, photo: 'data:image/jpeg;base64,Rk9UTy1NQUxB' } });
  assert.equal(bad.status, 422);
  assert.equal(bad.data.code, 'bloqueada');
  const login = await json('/api/admin/login', { method: 'POST', body: { email: 'test@samadhi.local', password: 'clave-de-prueba-123' } });
  const { stats } = (await json('/api/admin/tryon', { headers: { cookie: login.cookie, 'x-samadhi-admin': '1' } })).data;
  assert.equal(stats.month, 1);
  assert.equal(stats.errors, 1);
  assert.ok(stats.avgAiSeconds >= 0.5 && stats.avgSeconds >= stats.avgAiSeconds);
});
