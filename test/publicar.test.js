import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const D = 'samadhistyle.com.ar';
async function publicar(finalState) {
  const seen = { chunks: [], build: null, polls: 0 };
  const srv = http.createServer((req, res) => {
    const parts = [];
    req.on('data', (c) => parts.push(c)).on('end', () => {
      const body = Buffer.concat(parts);
      const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(o === undefined ? '' : JSON.stringify(o)); };
      const u = req.url;
      if (u.startsWith('/up/')) {
        assert.equal(req.headers['x-auth'], 'a');
        if (req.method === 'POST') return send(201);
        seen.chunks[Number(req.headers['upload-offset'])] = body;
        res.writeHead(204); return res.end();
      }
      if (u === '/api/catalog') return send(200, { products: [{ id: 1 }] });
      assert.equal(req.headers.authorization, 'Bearer secreto');
      const builds = `/api/hosting/v1/accounts/u1/websites/${D}/nodejs/builds`;
      if (u.startsWith('/api/hosting/v1/websites?')) return send(200, { data: [{ domain: `otra-${D}`, username: 'x' }, { domain: D, username: 'u1' }] });
      if (u === `${builds}/settings`) return send(404, {});
      if (u === '/api/hosting/v1/files/upload-urls') return send(200, { url: `http://127.0.0.1:${srv.address().port}/up/`, auth_key: 'a', rest_auth_key: 'b' });
      if (req.method === 'POST' && u === builds) { seen.build = JSON.parse(body); return send(200, { uuid: 'b1', state: 'pending' }); }
      if (u.startsWith(`${builds}?`)) return send(200, { data: [{ uuid: 'viejo', state: 'completed' }, { uuid: 'b1', state: ++seen.polls < 2 ? 'running' : finalState }] });
      if (u.endsWith('/logs')) return send(200, { logs: 'npm ERR' });
      send(500, {});
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pub-'));
  const zip = path.join(dir, 'tienda.zip');
  const data = Buffer.alloc(11 * 1024 * 1024, 7);
  fs.writeFileSync(zip, data);
  const p = spawn(process.execPath, ['scripts/publicar-hostinger.js', zip, 'Cambio'], {
    env: { ...process.env, HOSTINGER_API: base, SITE_URL: base, HOSTINGER_API_TOKEN: 'secreto', PAUSA_MS: '5' },
  });
  let out = '';
  p.stdout.on('data', (c) => { out += c; }); p.stderr.on('data', (c) => { out += c; });
  const code = await new Promise((r) => p.on('close', r));
  srv.close();
  fs.rmSync(dir, { recursive: true });
  return { code, out, seen, data };
}

test('publicar: sube el ZIP completo y espera la instalación', async () => {
  const { code, out, seen, data } = await publicar('completed');
  assert.equal(code, 0, out);
  assert.ok(Buffer.concat(seen.chunks.filter(Boolean)).equals(data));
  assert.equal(seen.build.entry_file, 'inicio.cjs');
  assert.equal(seen.build.source_options.archive_path, 'tienda.zip');
  assert.ok(!out.includes('secreto'));
});

test('publicar: si la instalación falla, avisa con error', async () => {
  const { code, out } = await publicar('failed');
  assert.equal(code, 1);
  assert.match(out, /falló en Hostinger/);
});
