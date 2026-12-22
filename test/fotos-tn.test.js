import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'samadhi-fotos-'));
const { run, get, all, readFile } = await import('../server/lib/db.js');
const { copyBatch, status, localBase } = await import('../server/lib/fotos-tn.js');

const TN = 'https://acdn-us.mitiendanube.com/stores/180/768/products/remera-abc123-1024-1024.webp';
const MALA = 'https://acdn-us.mitiendanube.com/stores/180/768/products/rota-999-1024-1024.webp';

test('nombre local sin el sufijo de tamaño', () => {
  assert.equal(localBase(TN), 'remera-abc123');
});

test('copia las fotos de Tiendanube a la base y cambia las referencias', async () => {
  run("INSERT INTO categories(id, name, slug) VALUES(900, 'Prueba', 'prueba-fotos')");
  run("INSERT INTO products(id, slug, name) VALUES(900, 'remera-fotos', 'Remera')");
  run('INSERT INTO images(product_id, url, position) VALUES(900, ?, 0)', TN);
  run('INSERT INTO images(product_id, url, position, color) VALUES(900, ?, 1, ?)', TN, 'Negro');
  run('INSERT INTO images(product_id, url, position) VALUES(900, ?, 2)', MALA);

  const asked = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u) => {
    asked.push(u);
    if (u.includes('rota-')) return new Response('no', { status: 404 });
    return new Response(Buffer.from(u.includes('-480-0') ? 'chica' : 'grande'), { headers: { 'content-type': 'image/webp' } });
  };
  try {
    assert.equal(status().pending, 2);
    const r = await copyBatch(10);
    assert.equal(r.copied, 1);
    assert.equal(r.failedNow.length, 1);
    assert.equal(r.pending, 0);
    assert.equal(r.failed, 1);
    assert.deepEqual(r.failedCatalog, [MALA]);
    assert.ok(asked.includes(TN));
    assert.ok(asked.some((u) => u.endsWith('remera-abc123-480-0.webp')));
  } finally {
    globalThis.fetch = realFetch;
  }
  const urls = all('SELECT url FROM images WHERE product_id = 900 ORDER BY position').map((x) => x.url);
  assert.deepEqual(urls, ['/uploads/tn/remera-abc123-1024.webp', '/uploads/tn/remera-abc123-1024.webp', MALA]);
  assert.equal(String(readFile('tn/remera-abc123-1024.webp').data), 'grande');
  assert.equal(String(readFile('tn/remera-abc123-480.webp').data), 'chica');
  assert.equal(get('SELECT color FROM images WHERE product_id = 900 AND position = 1').color, 'Negro');
});
