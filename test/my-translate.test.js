import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { sqliteDatetime, translate } from '../server/lib/my-translate.js';

const sql = (s, ...p) => translate(s, p).sql;

test('las fechas dan lo mismo que SQLite', () => {
  const db = new DatabaseSync(':memory:');
  for (const [base, ...mods] of [['2026-02-28 23:30:00', '+1 hours'], ['2026-03-01', '-1 day'], ['2026-12-27T10:20:30', '-90 minutes'], ['2026-12-27 10:20:30', 'start of day'], ['2024-02-29 00:00:00', '-3 hours'], ['nada']]) {
    assert.equal(sqliteDatetime(base, mods), db.prepare(`SELECT datetime(${[base, ...mods].map(() => '?').join(',')}) AS d`).get(base, ...mods).d);
  }
  assert.throws(() => sqliteDatetime('now', ['+1 month']));
});

test('los parámetros quedan en su lugar aunque haya fechas en el medio', () => {
  const t = translate("SELECT * FROM t WHERE a = ? AND at > datetime(?, '-1 day') AND b = ? LIMIT ?", ['x?', '2026-01-02 00:00:00', "y'", 5]);
  assert.equal(t.sql, "SELECT * FROM t WHERE a = ? AND at > '2026-01-01 00:00:00' AND b = ? LIMIT 5");
  assert.deepEqual(t.params, ['x?', "y'"]);
  assert.throws(() => translate('SELECT ?', []));
  assert.throws(() => translate('SELECT ?', [1, 2]));
});

test('una fecha con comillas no sale de su texto', () => {
  assert.equal(sql('SELECT datetime(?)', "2026-01-01' OR 1=1 -- "), 'SELECT NULL');
});

test('repetidos, LIKE y subconsultas sobre la misma tabla', () => {
  assert.equal(sql('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', 'a', 'b'), 'INSERT INTO settings(`key`, value) VALUES(?, ?) ON DUPLICATE KEY UPDATE value = VALUES(`value`)');
  assert.match(sql("SELECT 1 FROM t WHERE a NOT LIKE 'LIKE%'"), /a COLLATE utf8mb4_general_ci NOT LIKE 'LIKE%'/);
  assert.match(sql('UPDATE p SET a = 1 WHERE id IN (SELECT id FROM p ORDER BY id LIMIT ?)', 3), /IN \(SELECT \* FROM \(SELECT id FROM p ORDER BY id LIMIT 3\) AS sub1\)$/);
  assert.equal(sql("UPDATE v SET stock = MAX(0, stock + ?), a = 'IN (SELECT' WHERE id = ?", -2, 1), "UPDATE v SET stock = GREATEST(0, stock + (-2)), a = 'IN (SELECT' WHERE id = 1");
});

test('lo que no sabe traducir da error', () => {
  assert.throws(() => translate("SELECT strftime('%Y', at) FROM t"));
  assert.throws(() => translate("SELECT datetime(at, '-1 day') FROM t"));
});
