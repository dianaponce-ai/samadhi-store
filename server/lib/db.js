import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import LibsqlDatabase from 'libsql';
import crypto from 'node:crypto';
import path from 'node:path';
import { config } from './config.js';
import { openPg } from './pg-sync.js';
import { openMysql } from './my-sync.js';

// Formas de guardar los datos:
// · Archivo local (data/samadhi.db): para un servidor con disco o para probar en la compu.
// · Postgres (Neon): la base de la tienda en Vercel desde dic 2026. Se habla en SQL de SQLite y
//   pg-translate.js lo pasa a Postgres; pg-sync.js mantiene la misma forma de uso (sin await).
// · MySQL (Hostinger): igual que con Postgres, my-translate.js pasa cada consulta. Variables: DB_HOST, DB_NAME, DB_USER
//   y DB_PASSWORD (DB_PORT si no es 3306), o la DATABASE_URL=mysql://… que carga hPanel. Si están, tienen prioridad sobre las demás bases.
// · Turso (base en la nube, compatible con SQLite): para Vercel, donde el disco se borra en cada arranque.
//   Se usa una réplica local en /tmp que lee rápido; las escrituras van directo a Turso.
//   Variables: TURSO_DATABASE_URL y TURSO_AUTH_TOKEN (las agrega Vercel al conectar la base; también
//   se aceptan con un prefijo, ej. SAMADHI_TURSO_DATABASE_URL).
const envEnding = (suffix) => Object.entries(process.env).find(([k, v]) => (k === suffix || k.endsWith('_' + suffix)) && v)?.[1]?.trim() || '';
export const tursoUrl = envEnding('TURSO_DATABASE_URL') || envEnding('LIBSQL_URL');
const tursoToken = envEnding('TURSO_AUTH_TOKEN') || envEnding('LIBSQL_AUTH_TOKEN');
// Postgres (Neon): la integración de Vercel agrega DATABASE_URL (o POSTGRES_URL), a veces con un prefijo.
// Solo cuenta una dirección postgres:// (TURSO_DATABASE_URL también termina en _DATABASE_URL).
const pgEnv = (suffix) => Object.entries(process.env).find(([k, v]) => (k === suffix || k.endsWith('_' + suffix)) && /^postgres(ql)?:\/\//i.test(String(v || '').trim()))?.[1]?.trim() || '';
export const pgUrl = pgEnv('NEON_DATABASE_URL') || pgEnv('DATABASE_URL') || pgEnv('POSTGRES_URL');
const env = (k) => (process.env[k] || '').trim();
function mysqlFromUrl() {
  if (!/^mysql:\/\//i.test(env('DATABASE_URL'))) return null;
  const u = new URL(env('DATABASE_URL'));
  return { host: u.hostname, port: Number(u.port) || 3306, database: decodeURIComponent(u.pathname.slice(1)), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password) };
}
export const mysqlConn = env('DB_HOST') && env('DB_NAME')
  ? { host: env('DB_HOST'), port: Number(env('DB_PORT')) || 3306, database: env('DB_NAME'), user: env('DB_USER'), password: process.env.DB_PASSWORD || '' } : mysqlFromUrl();
export const dbKind = mysqlConn ? 'mysql' : pgUrl ? 'postgres' : tursoUrl ? 'turso' : 'archivo';
/** Base en la nube (MySQL, Neon o Turso): los datos no viven en el disco de la función. */
export const remoteDb = dbKind !== 'archivo';

function openDb() {
  if (mysqlConn) return openMysql(mysqlConn);
  if (pgUrl) return openPg(pgUrl);
  if (tursoUrl) {
    // Conexión directa a Turso (sin réplica): con las fotos guardadas en la base, la réplica bajaba
    // la base entera en cada arranque y agotaba la cuota de sincronización del plan.
    // DB_EMBEDDED_REPLICA=1 vuelve a la réplica local en /tmp.
    if (process.env.DB_EMBEDDED_REPLICA !== '1') {
      const conn = new LibsqlDatabase(tursoUrl, { authToken: tursoToken });
      conn.exec('PRAGMA foreign_keys = ON;');
      return conn;
    }
    const file = process.env.DB_REPLICA_FILE || path.join(process.env.VERCEL ? '/tmp' : config.dataDir, 'samadhi-replica.db');
    mkdirSync(path.dirname(file), { recursive: true });
    const conn = new LibsqlDatabase(file, { syncUrl: tursoUrl, authToken: tursoToken });
    conn.sync();
    conn.exec('PRAGMA foreign_keys = ON;');
    return conn;
  }
  mkdirSync(config.dataDir, { recursive: true });
  const conn = new DatabaseSync(process.env.DB_FILE || path.join(config.dataDir, 'samadhi.db'));
  conn.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  return conn;
}
export const db = openDb();

// Con Turso, cada instancia trae los cambios que hicieron las otras antes de atender un pedido.
let lastSync = Date.now();
export function syncDb(maxAgeMs = 1500) {
  if (dbKind !== 'turso' || process.env.DB_EMBEDDED_REPLICA !== '1' || Date.now() - lastSync < maxAgeMs) return;
  lastSync = Date.now();
  try { db.sync(); } catch (e) { console.error('[base] no se pudo sincronizar:', e.message); }
}

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  collection TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  ref_code TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  collection TEXT NOT NULL DEFAULT '',
  visible INTEGER NOT NULL DEFAULT 1,
  featured INTEGER NOT NULL DEFAULT 0,
  free_shipping INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  weight_kg REAL NOT NULL DEFAULT 0.5,
  height_cm REAL NOT NULL DEFAULT 5,
  width_cm REAL NOT NULL DEFAULT 30,
  depth_cm REAL NOT NULL DEFAULT 30,
  seo_title TEXT NOT NULL DEFAULT '',
  seo_description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS product_categories (
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, category_id)
);

CREATE TABLE IF NOT EXISTS variants (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  color TEXT NOT NULL DEFAULT '',
  size TEXT NOT NULL DEFAULT '',
  other TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL,
  promo_price INTEGER,
  stock INTEGER,
  sku TEXT NOT NULL DEFAULT '',
  barcode TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS variants_product ON variants(product_id);

CREATE TABLE IF NOT EXISTS images (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS images_product ON images(product_id);

CREATE TABLE IF NOT EXISTS banners (
  id INTEGER PRIMARY KEY,
  eyebrow TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  cta_label TEXT NOT NULL DEFAULT '',
  cta_link TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL,
  tone TEXT NOT NULL DEFAULT 'dark',
  position INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  dni TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  token TEXT NOT NULL UNIQUE,
  customer_id INTEGER REFERENCES customers(id),
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  dni TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending_payment',
  payment_status TEXT NOT NULL DEFAULT 'pending',
  payment_id TEXT NOT NULL DEFAULT '',
  payment_method TEXT NOT NULL DEFAULT '',
  mp_preference_id TEXT NOT NULL DEFAULT '',
  subtotal INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  shipping_cost INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  coupon_code TEXT NOT NULL DEFAULT '',
  shipping_method TEXT NOT NULL,
  shipping_address TEXT NOT NULL DEFAULT '{}',
  shipping_branch TEXT NOT NULL DEFAULT '',
  andreani_number TEXT NOT NULL DEFAULT '',
  tracking_status TEXT NOT NULL DEFAULT '',
  tracking_events TEXT NOT NULL DEFAULT '[]',
  customer_note TEXT NOT NULL DEFAULT '',
  internal_note TEXT NOT NULL DEFAULT '',
  stock_applied INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  paid_at TEXT,
  shipped_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS orders_created ON orders(created_at);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER,
  variant_id INTEGER,
  name TEXT NOT NULL,
  variant_label TEXT NOT NULL DEFAULT '',
  sku TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  unit_price INTEGER NOT NULL,
  qty INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  kind TEXT NOT NULL,
  message TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS coupons (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL DEFAULT 'percent',
  value INTEGER NOT NULL DEFAULT 0,
  min_subtotal INTEGER NOT NULL DEFAULT 0,
  max_uses INTEGER,
  uses INTEGER NOT NULL DEFAULT 0,
  starts_at TEXT,
  ends_at TEXT,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS admin_users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS files (
  name TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  data BLOB NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS webhook_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  source TEXT NOT NULL,
  payload TEXT NOT NULL,
  result TEXT NOT NULL
);
`);

// Migraciones simples: columnas agregadas después de la primera versión.
for (const [table, col, def] of [
  ['admin_users', 'role', "TEXT NOT NULL DEFAULT 'admin'"],
  ['customers', 'password_hash', 'TEXT'],
  ['customers', 'birthday', 'TEXT'], // cumpleaños, "MM-DD"
  ['customers', 'email_verified_at', 'TEXT'], // cuándo comprobó que el email es suyo
  ['orders', 'by_account', 'INTEGER'], // cuenta con la que se hizo el pedido (vacío: compró sin ingresar)
  ['banners', 'video_url', "TEXT NOT NULL DEFAULT ''"],
  ['images', 'color', "TEXT NOT NULL DEFAULT ''"], // foto de un color puntual (vacío: foto general)
  ['orders', 'source', "TEXT NOT NULL DEFAULT ''"], // 'tiendanube': venta importada (no manda emails ni toca stock)
  ['orders', 'visit', "TEXT NOT NULL DEFAULT ''"], // visita del embudo de compras que hizo el pedido
  ['orders', 'micorreo_at', 'TEXT'], // cuándo se cargó el envío en MiCorreo
]) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}

const clean = (r) => { if (!r) return null; const o = { ...r }; delete o._metadata; return o; };
export const all = (sql, ...p) => db.prepare(sql).all(...p).map(clean);
export const get = (sql, ...p) => clean(db.prepare(sql).get(...p));
export const run = (sql, ...p) => {
  const r = db.prepare(sql).run(...p);
  return { changes: Number(r.changes), lastInsertRowid: r.lastInsertRowid };
};

export function tx(fn) {
  db.exec(dbKind === 'postgres' ? 'BEGIN' : 'BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const DEFAULT_SETTINGS = {
  store: {
    name: 'Samadhi Style',
    tagline: 'Lo auténtico también se viste.',
    email: '',
    phone: '',
    whatsapp: '(0221) 5046554',
    instagram: 'samadhistyle',
    address: '',
    announcement: '10% OFF pagando con transferencia · 3 cuotas sin interés · Envíos a todo el país',
    spaUrl: 'https://www.casasamadhi.online/', // botón "Spa": web de Casa Samadhi
  },
  shipping: {
    pickupEnabled: true,
    pickupAddress: '',
    pickupHours: '',
    freeShippingFrom: 0,
    correoDomicilio: true,
    correoSucursal: true,
    correoAjuste: 0, // % sobre la lista de precios de Correo Argentino
    extraHandling: 0,
    origin: { calle: '', numero: '', codigoPostal: '', localidad: '', region: 'AR-C', pais: 'Argentina' },
    sender: { nombreCompleto: 'Samadhi Style', email: '', documentoTipo: 'CUIT', documentoNumero: '', telefono: '' },
  },
  payments: {
    installments: 3,
    interestFree: true, // la tienda dice "sin interés"; que lo sean se activa en Mercado Pago
    transferEnabled: true,
    transferDiscount: 10,
    bankHolder: '',
    bankName: '',
    bankCbu: '',
    bankAlias: '',
    transferHours: 48,
  },
  checkout: {
    requireDni: true,
    orderPrefix: 'S',
    nextOrderNumber: 1001,
  },
  // Medición de la tienda: Google Analytics 4, Google Tag Manager y píxel de Meta (se cargan en la vidriera si hay ID).
  tracking: {
    ga4Id: '',
    gtmId: '',
    metaPixelId: '',
    ecommerce: true,
  },
};

export function getSetting(key) {
  const r = get('SELECT value FROM settings WHERE key = ?', key);
  const base = DEFAULT_SETTINGS[key] ?? {};
  if (!r) return structuredClone(base);
  const v = JSON.parse(r.value);
  return typeof base === 'object' && !Array.isArray(base) ? deepMerge(structuredClone(base), v) : v;
}
export function setSetting(key, value) {
  run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
}
function deepMerge(a, b) {
  for (const [k, v] of Object.entries(b || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object') a[k] = deepMerge(a[k], v);
    else a[k] = v;
  }
  return a;
}

// Sin SESSION_SECRET (ej. en Vercel) se genera una clave una sola vez y se guarda en la base,
// así todas las instancias firman las sesiones con la misma.
if (config.ephemeralSecret) {
  let r = get("SELECT value FROM settings WHERE key = '_session_secret'");
  if (!r) {
    run("INSERT OR IGNORE INTO settings(key, value) VALUES('_session_secret', ?)", JSON.stringify(crypto.randomBytes(32).toString('hex')));
    r = get("SELECT value FROM settings WHERE key = '_session_secret'");
  }
  config.sessionSecret = JSON.parse(r.value);
  config.ephemeralSecret = false;
}

/**
 * Muchas escrituras de una vez. Con Turso cada sentencia suelta es un viaje a la base;
 * acá van todas juntas en una transacción (un solo envío por tanda). Con archivo local corre normal.
 * statements: [[sql, ...params], ...]
 */
const lit = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return `X'${Buffer.from(v).toString('hex')}'`;
  return `'${String(v).replace(/\u0000/g, '').replace(/'/g, "''")}'`;
};
export function inlineSql(sql, params) {
  let i = 0;
  return sql.replace(/\?/g, () => lit(params[i++]));
}
export function runBatch(statements, chunk = 400) {
  if (db.batch) return db.batch(statements);
  if (dbKind !== 'turso') return tx(() => { for (const [sql, ...p] of statements) run(sql, ...p); });
  for (let k = 0; k < statements.length; k += chunk) {
    const body = statements.slice(k, k + chunk).map(([sql, ...p]) => inlineSql(sql, p).trim().replace(/;$/, '')).join(';\n');
    db.exec(`BEGIN;\n${body};\nCOMMIT;`);
  }
}

/** Archivos subidos desde el panel: en disco con archivo local, en la base con Turso. */
export function saveFile(name, type, buf) {
  run('INSERT OR REPLACE INTO files(name, type, data) VALUES(?,?,?)', name, type, buf);
}
export function readFile(name) {
  const r = get('SELECT type, data FROM files WHERE name = ?', name);
  return r ? { type: r.type, data: Buffer.from(r.data) } : null;
}
