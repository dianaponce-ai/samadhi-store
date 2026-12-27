// Copia de Postgres a SQLite. Necesita un Postgres vacío de prueba: TEST_PG_URL=postgres://postgres@localhost:5432/prueba
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import { decryptWith } from '../server/lib/cifrado.js';
import { migrar } from '../scripts/migrar-desde-postgres.js';

const url = process.env.TEST_PG_URL;
const dir = mkdtempSync(path.join(tmpdir(), 'migrar-'));
test.after(() => rmSync(dir, { recursive: true, force: true }));

test('si no se puede conectar, no deja ningún archivo', async () => {
  await assert.rejects(migrar('postgres://x@127.0.0.1:1/x', path.join(dir, 'nada.db'), { log() {} }));
  assert.deepEqual(readdirSync(dir), []);
});

test('copia todo y guarda la base anterior al reemplazar', { skip: !url && 'falta TEST_PG_URL' }, async () => {
  const seed = `
    const { run } = await import(process.cwd() + '/server/lib/db.js'); await import(process.cwd() + '/server/app.js');
    const { saveMpKeys } = await import(process.cwd() + '/server/lib/mp-keys.js'); saveMpKeys({ accessToken: 'APP_USR-prueba' }, 'x');
    run("INSERT INTO customers(id, email, name) VALUES(7, 'ñandú@example.com', ?)", "Ñ 'O");
    run("INSERT INTO orders(id, number, token, email, name, subtotal, total, shipping_method, customer_id) VALUES(9, 'S1001', 't', 'x@example.com', 'X', 15000, 15000, 'retiro', 7)");
    run("INSERT INTO files(name, type, data) VALUES('a.webp', 'image/webp', ?)", Buffer.from([0, 255, 1, 0]));
    process.exit(0);`;
  const script = path.join(dir, 'carga.mjs');
  writeFileSync(script, seed);
  const r = spawnSync(process.execPath, [script], { env: { ...process.env, DATABASE_URL: url, VERCEL: '1' }, encoding: 'utf8' });
  rmSync(script);
  assert.equal(r.status, 0, r.stderr);

  process.env.SESSION_SECRET = 'clave-del-servidor-nuevo';
  const file = path.join(dir, 'samadhi.db');
  const counts = await migrar(url, file, { log() {} });
  assert.equal(counts.orders, 1);
  const db = new DatabaseSync(file);
  assert.equal(db.prepare('SELECT name FROM customers WHERE id = 7').get().name, "Ñ 'O");
  assert.equal(db.prepare('SELECT total FROM orders WHERE id = 9').get().total, 15000);
  assert.deepEqual([...db.prepare("SELECT data FROM files WHERE name = 'a.webp'").get().data], [0, 255, 1, 0]);
  const keys = JSON.parse(db.prepare("SELECT value FROM settings WHERE key = '_mp_keys'").get().value);
  assert.equal(decryptWith(['clave-del-servidor-nuevo'], keys.accessToken), 'APP_USR-prueba');
  db.close();

  await migrar(url, file, { log() {} });
  assert.ok(existsSync(file));
  assert.equal(readdirSync(dir).filter((f) => f.startsWith('samadhi.db.anterior-')).length, 1);
});
