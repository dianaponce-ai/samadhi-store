// MySQL o MariaDB (Hostinger) con la misma forma de uso que SQLite: db.prepare(sql).all/get/run y db.exec(sql), sincrónicos.
import { openBridge, fixParams, fixRow } from './db-sync.js';
import { translate } from './my-translate.js';
import { splitStatements } from './pg-translate.js';

export function openMysql(conn) {
  const call = openBridge(new URL('./my-worker.js', import.meta.url), { conn });
  const q = (sql, values = []) => {
    const t = translate(sql, fixParams(values));
    if (t.skip) return { rows: [], rowCount: 0 };
    // MySQL no tiene CREATE INDEX IF NOT EXISTS.
    if (t.index && call({ op: 'query', sql: 'SELECT 1 AS x FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ? LIMIT 1', params: [t.index.table, t.index.name] }).rows.length) return { rows: [], rowCount: 0 };
    return call({ op: 'query', sql: t.sql, params: t.params });
  };
  return {
    kind: 'mysql',
    prepare(sql) {
      return {
        all: (...p) => q(sql, p).rows.map(fixRow),
        get: (...p) => { const r = q(sql, p).rows[0]; return r ? fixRow(r) : undefined; },
        run: (...p) => { const r = q(sql, p); return { changes: r.rowCount, lastInsertRowid: r.insertId ?? null }; },
      };
    },
    exec(sql) { for (const s of splitStatements(sql)) q(s); },
    /** Varias sentencias [sql, ...params] en una transacción. */
    batch(list) {
      const tl = list.map(([sql, ...p]) => translate(sql, fixParams(p))).filter((t) => !t.skip).map((t) => [t.sql, t.params]);
      if (tl.length) call({ op: 'batch', list: tl });
    },
    sync() {},
  };
}
