// Puente sincrónico con una base en la nube: cada consulta va a un hilo aparte (pg-worker.js o my-worker.js)
// y este hilo espera la respuesta con Atomics.wait. Así la tienda usa Postgres o MySQL igual que SQLite, sin await.
import { Worker, MessageChannel, receiveMessageOnPort } from 'node:worker_threads';

const TIMEOUT_MS = 60000;

export function openBridge(workerUrl, data) {
  const flag = new SharedArrayBuffer(4);
  const signal = new Int32Array(flag);
  const { port1, port2 } = new MessageChannel();
  const worker = new Worker(workerUrl, { workerData: { port: port2, flag, ...data }, transferList: [port2] });
  worker.unref();

  let seq = 0;
  return function call(msg) {
    const id = ++seq;
    Atomics.store(signal, 0, 0);
    port1.postMessage({ ...msg, id });
    const deadline = Date.now() + TIMEOUT_MS;
    for (;;) {
      const r = Atomics.wait(signal, 0, 0, Math.max(1, deadline - Date.now()));
      const got = receiveMessageOnPort(port1);
      // Una respuesta que llegó tarde es de una consulta anterior que ya se dio por vencida: no es de ésta.
      if (got && got.message.id !== id) { Atomics.store(signal, 0, 0); continue; }
      if (got) {
        const m = got.message;
        if (!m.ok) { const e = new Error(m.error); e.code = m.code; if (process.env.DEBUG_PG) console.error('[base]', m.error, '←', String(msg.sql || msg.list?.map((x) => x[0]).slice(0, 3).join(' | ')).slice(0, 400)); throw e; }
        return m;
      }
      if (r === 'timed-out' || Date.now() >= deadline) throw new Error('La base de datos no respondió a tiempo.');
    }
  };
}

export const fixParams = (p) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : typeof v === 'bigint' ? Number(v) : v));
export const fixRow = (r) => { for (const k in r) if (r[k] instanceof Uint8Array && !Buffer.isBuffer(r[k])) r[k] = Buffer.from(r[k]); return r; };
