// Hilo aparte que habla con MySQL o MariaDB (Hostinger). Ver db-sync.js.
import { workerData } from 'node:worker_threads';
import mysql from 'mysql2/promise';

const { port, flag, conn: options } = workerData;
const signal = new Int32Array(flag);

// NO_BACKSLASH_ESCAPES y PIPES_AS_CONCAT: textos y "||" como en SQLite. Estricto: un dato que no entra da error, no se recorta.
const MODE = 'STRICT_TRANS_TABLES,NO_BACKSLASH_ESCAPES,PIPES_AS_CONCAT,NO_AUTO_VALUE_ON_ZERO,NO_ENGINE_SUBSTITUTION';

let client = null;
async function conn() {
  if (client) return client;
  const c = await mysql.createConnection({
    ...options,
    // MySQL 8 pide su clave pública para ingresar. Sólo se acepta si la base está en este mismo servidor.
    allowPublicKeyRetrieval: ['localhost', '127.0.0.1', '::1'].includes(options.host),
    charset: 'utf8mb4_bin', dateStrings: true, decimalNumbers: true, connectTimeout: 20000,
    maxPreparedStatements: 200, enableKeepAlive: true,
  });
  c.on('error', () => { if (client === c) client = null; });
  await c.query(`SET SESSION sql_mode = '${MODE}', group_concat_max_len = 1000000`);
  // El hosting puede cortar enseguida las conexiones quietas; si no deja cambiarlo, se reconecta sola.
  await c.query('SET SESSION wait_timeout = 28800').catch(() => {});
  client = c;
  return c;
}

const once = async (sql, params) => { const c = await conn(); return (params?.length ? await c.execute(sql, params) : await c.query(sql))[0]; };

let inTx = false;
async function query(sql, params) {
  try { return await once(sql, params); }
  catch (e) {
    const lost = e.fatal || /closed state|ECONNRESET|EPIPE|PROTOCOL_CONNECTION_LOST|ER_CLIENT_INTERACTION_TIMEOUT/.test(`${e.code} ${e.message}`);
    if (lost) { client?.destroy(); client = null; }
    // Si la conexión se cortó por estar quieta, se reconecta una vez, salvo en una transacción.
    if (lost && !inTx && !/ACCESS_DENIED|ETIMEDOUT|ECONNREFUSED|ENOTFOUND/.test(e.code)) return once(sql, params);
    throw e;
  }
}
const pack = (r) => (Array.isArray(r) ? { rows: r, rowCount: r.length } : { rows: [], rowCount: r.affectedRows ?? 0, insertId: r.insertId || null });

port.on('message', async (m) => {
  let reply;
  try {
    if (m.op === 'query') {
      if (/^START TRANSACTION/i.test(m.sql)) inTx = true;
      reply = { ok: true, ...pack(await query(m.sql, m.params)) };
      if (/^(COMMIT|ROLLBACK)\b/i.test(m.sql)) inTx = false;
    } else if (m.op === 'batch') {
      await query('SELECT 1'); // si la conexión estaba cortada, se reabre antes de empezar
      const c = await conn();
      await c.query('START TRANSACTION');
      try {
        for (const [sql, params] of m.list) {
          try { await once(sql, params); } catch (e) { e.message += ` (en: ${String(sql).slice(0, 200)})`; throw e; }
        }
        await c.query('COMMIT');
      } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
      reply = { ok: true, rows: [], rowCount: m.list.length };
    } else reply = { ok: false, error: 'operación desconocida' };
  } catch (e) {
    if (/^(COMMIT|ROLLBACK)\b/i.test(m.sql || '')) inTx = false;
    // El panel reconoce los repetidos por la palabra UNIQUE, como los informa SQLite.
    reply = { ok: false, error: e.code === 'ER_DUP_ENTRY' ? `UNIQUE constraint failed: ${e.message}` : e.message, code: e.code };
  }
  port.postMessage({ ...reply, id: m.id });
  Atomics.store(signal, 0, 1);
  Atomics.notify(signal, 0);
});
