// Copia de Postgres a MySQL. Corre con scripts/probar-mysql.js y un Postgres vacío: TEST_PG_URL=postgres://postgres@localhost:5432/prueba
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const url = process.env.TEST_PG_URL;
const skip = (!url || !process.env.DB_HOST) && 'faltan TEST_PG_URL y MySQL';
const dir = mkdtempSync(path.join(tmpdir(), 'migrar-'));
test.after(() => rmSync(dir, { recursive: true, force: true }));
const pgEnv = { ...process.env, DATABASE_URL: url, DB_HOST: '', DB_NAME: '', VERCEL: '1', SESSION_SECRET: '' };
const enPostgres = (code) => {
  const script = path.join(dir, 'x.mjs');
  writeFileSync(script, `const db = await import(${JSON.stringify(path.resolve('server/lib/db.js'))}); const { run, all } = db; await import(${JSON.stringify(path.resolve('server/app.js'))});\n${code}\nprocess.exit(0);`);
  const r = spawnSync(process.execPath, [script], { env: pgEnv, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
};
const migrar = (...args) => spawnSync(process.execPath, ['scripts/migrar-desde-postgres.js', ...args], { env: { ...process.env, MIGRAR_DESDE: url, SESSION_SECRET: 'clave-del-servidor-nuevo' }, encoding: 'utf8' });

test('copia todo, no se repite sola y no pisa pedidos de la tienda nueva', { skip }, async () => {
  enPostgres(`
    const { saveMpKeys } = await import(${JSON.stringify(path.resolve('server/lib/mp-keys.js'))}); saveMpKeys({ accessToken: 'APP_USR-prueba' }, 'x');
    run("INSERT INTO customers(id, email, name) VALUES(7, 'ñandú@example.com', ?)", "Ñ 'O \\\\ 🌸");
    run("INSERT INTO orders(id, number, token, email, name, subtotal, total, shipping_method, customer_id) VALUES(9, 'S1001', 't', 'x@example.com', 'X', 15000, 15000, 'retiro', 7)");
    run("INSERT INTO order_items(order_id, name, unit_price, qty) VALUES(9, 'Jean', 15000, 1)");
    run("INSERT INTO files(name, type, data) VALUES('a.webp', 'image/webp', ?)", Buffer.from([0, 255, 1, 0, 39, 92]));`);

  const { all, get, run } = await import('../server/lib/db.js');
  let r = spawnSync(process.execPath, ['scripts/migrar-desde-postgres.js'], { env: { ...process.env, MIGRAR_DESDE: 'postgres://x@127.0.0.1:1/x', SESSION_SECRET: 'x' }, encoding: 'utf8' });
  assert.equal(r.status, 1);

  r = migrar();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 pedidos, 1 clientas/);
  assert.equal(get('SELECT name FROM customers WHERE id = 7').name, "Ñ 'O \\ 🌸");
  assert.equal(get('SELECT total FROM orders WHERE id = 9').total, 15000);
  assert.deepEqual([...get("SELECT data FROM files WHERE name = 'a.webp'").data], [0, 255, 1, 0, 39, 92]);
  const { decryptWith } = await import('../server/lib/cifrado.js');
  assert.equal(decryptWith(['clave-del-servidor-nuevo'], JSON.parse(get("SELECT value FROM settings WHERE key = '_mp_keys'").value).accessToken), 'APP_USR-prueba');

  assert.equal(migrar().status, 1); // ya está hecha

  // Lo último que entró en la tienda vieja.
  enPostgres("run(\"INSERT INTO orders(id, number, token, email, name, subtotal, total, shipping_method) VALUES(10, 'S1002', 't2', 'x@example.com', 'X', 1, 1, 'retiro')\");");
  r = migrar('--reemplazar');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(all('SELECT id FROM orders').length, 2);

  run("INSERT INTO orders(number, token, email, name, subtotal, total, shipping_method) VALUES('S1003', 'nuevo', 'x@example.com', 'X', 1, 1, 'retiro')");
  r = migrar('--reemplazar');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /1 pedidos que no están/);
  assert.equal(all('SELECT id FROM orders').length, 3);

  // Borrar un pedido borra sus prendas, como en las otras bases.
  run('DELETE FROM orders WHERE id = 9');
  assert.equal(all('SELECT id FROM order_items').length, 0);
});
