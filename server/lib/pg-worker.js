// Hilo aparte que habla con Postgres (Neon). El hilo principal le manda una consulta y espera la respuesta
// sin soltar el control (ver pg-sync.js), así el resto de la tienda sigue usando la base de forma sincrónica.
import { workerData } from 'node:worker_threads';
import pg from 'pg';

const { port, flag, url } = workerData;
const signal = new Int32Array(flag);
pg.types.setTypeParser(20, (v) => Number(v)); // bigint
pg.types.setTypeParser(1700, (v) => Number(v)); // numeric
pg.types.setTypeParser(16, (v) => (v === 't' ? 1 : 0)); // boolean: como SQLite, 1 o 0

let client = null;
async function conn() {
  if (client) return client;
  const c = new pg.Client({ connectionString: url, ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false }, connectionTimeoutMillis: 20000 });
  c.on('error', () => { client = null; });
  await c.connect();
  client = c;
  return c;
}

async function once(sql, params) {
  const c = await conn();
  return c.query({ text: sql, values: params });
}
// Si la conexión se cortó (Neon apaga la base cuando no hay visitas), se reconecta una vez, salvo en una transacción.
let inTx = false;
async function query(sql, params) {
  try { return await once(sql, params); }
  catch (e) {
    if (!inTx && /terminat|ECONNRESET|Connection terminated|not queryable|closed/i.test(String(e.message))) { client = null; return once(sql, params); }
    throw e;
  }
}

port.on('message', async (m) => {
  let reply;
  try {
    if (m.op === 'query') {
      if (/^BEGIN\b/i.test(m.sql)) inTx = true;
      const r = await query(m.sql, m.params || []);
      if (/^(COMMIT|ROLLBACK)\b/i.test(m.sql)) inTx = false;
      reply = { ok: true, rows: r.rows || [], rowCount: r.rowCount ?? 0 };
    } else if (m.op === 'batch') {
      // Varias sentencias en una sola transacción.
      const c = await conn();
      await c.query('BEGIN');
      try {
        for (const [sql, params] of m.list) {
          try { await c.query({ text: sql, values: params || [] }); } catch (e) { e.message += ` (en: ${String(sql).slice(0, 200)})`; throw e; }
        }
        await c.query('COMMIT');
      } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
      reply = { ok: true, rows: [], rowCount: m.list.length };
    } else reply = { ok: false, error: 'operación desconocida' };
  } catch (e) {
    if (/^(COMMIT|ROLLBACK)\b/i.test(m.sql || '')) inTx = false;
    reply = { ok: false, error: e.message, code: e.code };
  }
  port.postMessage({ ...reply, id: m.id });
  Atomics.store(signal, 0, 1);
  Atomics.notify(signal, 0);
});
