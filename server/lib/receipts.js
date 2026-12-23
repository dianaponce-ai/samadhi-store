// Comprobantes de transferencia que suben las clientas. Tienen datos bancarios, así que viven en su propia tabla:
// nunca pasan por /uploads (que es público) y sólo se abren desde el panel, con la sesión del equipo.
import { db, all, get, run } from './db.js';
import { HttpError } from './util.js';

db.exec(`
CREATE TABLE IF NOT EXISTS payment_receipts (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  type TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS payment_receipts_order ON payment_receipts(order_id);
`);

export const RECEIPT_LIMIT = '4mb'; // Vercel corta los pedidos de más de 4,5 MB
export const MAX_RECEIPTS = 5;
export const RECEIPT_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

/** El tipo sale del contenido del archivo, no de lo que diga el navegador. */
function sniff(buf) {
  if (buf.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  return null;
}

export function saveReceipt(order, buf) {
  if (order.payment_method !== 'transferencia') throw new HttpError(400, 'Este pedido no se paga por transferencia.');
  if (order.status !== 'pending_payment') throw new HttpError(409, 'Este pedido ya no está esperando el pago. Si tenés dudas, escribinos.');
  const type = Buffer.isBuffer(buf) && buf.length ? sniff(buf) : null;
  if (!type) throw new HttpError(400, 'Subí el comprobante como foto (JPG, PNG o WebP) o PDF.');
  if (receiptsOf(order.id).length >= MAX_RECEIPTS) throw new HttpError(409, `Ya recibimos ${MAX_RECEIPTS} archivos para este pedido. Si falta algo, escribinos.`);
  run('INSERT INTO payment_receipts(order_id, type, size, data) VALUES(?,?,?,?)', order.id, type, buf.length, buf);
}

/** Lista sin el archivo. */
export const receiptsOf = (orderId) => all('SELECT id, at, type, size FROM payment_receipts WHERE order_id = ? ORDER BY id', orderId);

export function readReceipt(orderId, id) {
  const r = get('SELECT type, data FROM payment_receipts WHERE id = ? AND order_id = ?', id, orderId);
  return r ? { type: r.type, data: Buffer.from(r.data) } : null;
}
