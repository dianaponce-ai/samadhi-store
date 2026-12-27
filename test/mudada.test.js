// Después de la mudanza, la tienda publicada en Vercel se puede mirar pero no toma pedidos.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(os.tmpdir(), 'samadhi-mudada-'));
Object.assign(process.env, { DATA_DIR: dir, DB_FILE: path.join(dir, 'm.db'), VERCEL_ENV: 'production' });
const { default: handler } = await import('../api/index.js');
const server = http.createServer(handler).listen(0);
await new Promise((r) => server.once('listening', r));
const url = `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.close(); server.closeAllConnections(); });

test('se ve el catálogo, y pedidos, avisos y tareas reciben 503', async () => {
  assert.equal((await fetch(`${url}/api/catalog`)).status, 200);
  for (const ruta of ['/api/orders', '/api/webhooks/mercadopago', '/api/auth/login', '/api/admin/login']) {
    const r = await fetch(url + ruta, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 503, ruta);
    assert.ok((await r.json()).error);
  }
  assert.equal((await fetch(`${url}/api/cron`)).status, 503);
});
