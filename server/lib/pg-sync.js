// Postgres (Neon) con la misma forma de uso que SQLite: db.prepare(sql).all/get/run y db.exec(sql), sincrónicos.
// Cada consulta va a un hilo aparte (pg-worker.js) y este hilo espera la respuesta con Atomics.wait.
import 'pg'; // así Vercel incluye el paquete en la función (lo usa pg-worker.js)
import { Worker, MessageChannel, receiveMessageOnPort } from 'node:worker_threads';
import { translate, splitStatements, ID_TABLES, PG_FUNCTIONS } from './pg-translate.js';

const TIMEOUT_MS = 60000;

export function openPg(url) {
  const flag = new SharedArrayBuffer(4);
  const signal = new Int32Array(flag);
  const { port1, port2 } = new MessageChannel();
  const worker = new Worker(new URL('./pg-worker.js', import.meta.url), { workerData: { port: port2, flag, url }, transferList: [port2] });
  worker.unref();

  function call(msg) {
    Atomics.store(signal, 0, 0);
    port1.postMessage(msg);
    const deadline = Date.now() + TIMEOUT_MS;
    for (;;) {
      const r = Atomics.wait(signal, 0, 0, Math.max(1, deadline - Date.now()));
      const got = receiveMessageOnPort(port1);
      if (got) {
        const m = got.message;
        if (!m.ok) { const e = new Error(m.error); e.code = m.code; if (process.env.DEBUG_PG) console.error('[pg]', m.error, '←', String(msg.sql || msg.list?.map((x) => x[0]).slice(0, 3).join(' | ')).slice(0, 400)); throw e; }
        return m;
      }
      if (r === 'timed-out' || Date.now() >= deadline) throw new Error('La base de datos no respondió a tiempo.');
    }
  }
  const fixParams = (p) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : typeof v === 'bigint' ? Number(v) : v));
  const fixRow = (r) => { for (const k in r) if (r[k] instanceof Uint8Array && !Buffer.isBuffer(r[k])) r[k] = Buffer.from(r[k]); return r; };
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
