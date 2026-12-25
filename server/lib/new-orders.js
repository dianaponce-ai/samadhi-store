// Aviso de pedido pagado para la alarma del panel. Suena con el pago, no al crearse el pedido (así lo pidió Francisco).
// El panel pregunta cada 20 segundos. Para no tener la base de Neon despierta todo el día (el plan gratis
// se corta al gastar sus horas), el número del último pago confirmado (order_events, kind 'paid') se guarda en la caché de Vercel y la base
// sólo se consulta cuando hay algo nuevo o cuando la caché vence. Fuera de Vercel, getCache usa la memoria.
import { getCache, waitUntil } from '@vercel/functions';
import { all, get } from './db.js';

const KEY = 'ultimo-pago';
const TTL = 30 * 60; // si se perdiera un aviso, el pedido suena igual cuando vence
const cache = getCache({ namespace: 'samadhi-pedidos' });
const save = (id) => cache.set(KEY, { id }, { ttl: TTL }).catch((e) => console.error('[alarma]', e.message));

/** Se llama apenas el pedido queda pagado (Mercado Pago o marcado a mano). No lo demora ni puede hacerlo fallar. */
export const announcePaid = (id) => waitUntil(save(Number(id)));

const lastInDb = () => Number(get('SELECT MAX(id) AS id FROM order_events WHERE kind = ?', 'paid').id) || 0;

/** Pedidos pagados después del aviso `after` (sin `after`, sólo el punto de partida). `allowed` se consulta antes de mostrar datos. */
export async function newOrders(after, allowed) {
  // Se guarda { id } para que 0 (todavía ningún pago) también cuente como dato y no se consulte la base cada vez.
  let last = (await cache.get(KEY).catch(() => null))?.id ?? null;
  if (last === null) { last = lastInDb(); await save(last); }
  if (after === null || last <= after) return { last: Math.max(last, after || 0), rows: [] };
  if (!allowed()) return null;
  last = lastInDb();
  const rows = all(`SELECT o.id, o.number, o.name, o.total, o.status FROM order_events e JOIN orders o ON o.id = e.order_id
                    WHERE e.kind = 'paid' AND e.id > ? AND e.id <= ? ORDER BY e.id DESC LIMIT 20`, after, last);
  return { last, rows };
}
