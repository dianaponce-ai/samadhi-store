// Postgres (Neon) con la misma forma de uso que SQLite: db.prepare(sql).all/get/run y db.exec(sql), sincrónicos.
// Cada consulta va a un hilo aparte (pg-worker.js): ver db-sync.js.
import 'pg'; // así Vercel incluye el paquete en la función (lo usa pg-worker.js)
import { openBridge, fixParams, fixRow } from './db-sync.js';
import { translate, splitStatements, ID_TABLES, PG_FUNCTIONS } from './pg-translate.js';

export function openPg(url) {
  const call = openBridge(new URL('./pg-worker.js', import.meta.url), { url });
  const q = (sql, params = [], opts) => {
    const t = translate(sql, opts);
    if (t.skip) return { rows: [], rowCount: 0, table: null };
    return { ...call({ op: 'query', sql: t.sql, params: fixParams(params) }), table: t.table };
  };

  const db = {
    kind: 'postgres',
    prepare(sql) {
      return {
        all: (...p) => q(sql, p).rows.map(fixRow),
        get: (...p) => { const r = q(sql, p).rows[0]; return r ? fixRow(r) : undefined; },
        run: (...p) => {
          const r = q(sql, p, { withId: true });
          return { changes: r.rowCount, lastInsertRowid: r.rows?.[0]?.id ?? null };
        },
      };
    },
    exec(sql) { for (const s of splitStatements(sql)) q(s); },
    /** Varias sentencias [sql, ...params] en una transacción; después pone al día los contadores de id. */
    batch(list) {
      const tables = new Set();
      const tl = list.map(([sql, ...p]) => { const t = translate(sql); if (t.table) tables.add(t.table); return t.skip ? null : [t.sql, fixParams(p)]; }).filter(Boolean);
      for (let i = 0; i < tl.length; i += 500) call({ op: 'batch', list: tl.slice(i, i + 500) });
      for (const t of tables) if (ID_TABLES.has(t)) q(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), GREATEST((SELECT MAX(id) FROM ${t}), 1))`);
    },
    sync() {},
  };
  // Funciones de SQLite recreadas en la base. Si otra instancia las está creando a la vez, alcanza con que existan.
  for (const stmt of PG_FUNCTIONS.split(/;\n(?=CREATE|DO|$)/).map((x) => x.trim().replace(/;$/, '')).filter(Boolean)) {
    try { call({ op: 'query', sql: stmt, params: [] }); } catch (e) { if (!/concurrently|already exists|duplicate/i.test(e.message)) throw e; }
  }
  return db;
}
