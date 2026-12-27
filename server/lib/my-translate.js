// Traduce el SQL de la tienda (escrito para SQLite) al de MySQL y MariaDB, para usar la base de Hostinger
// sin reescribir cada consulta. Cubre lo que usa este código; lo que no conoce da error, no un resultado distinto.
//
// Ojo al escribir un UPDATE: MySQL aplica las asignaciones en orden y las siguientes ven el valor nuevo.
// Si una columna depende del valor anterior de otra, tiene que ir antes (ver saveVisit en funnel.js).

const PKS = { settings: ['key'], files: ['name'], product_categories: ['product_id', 'category_id'] };

// MySQL no indexa textos sin largo. Las claves (PRIMARY KEY, UNIQUE) se detectan solas; acá van las columnas de CREATE INDEX.
const INDEXED = new Set(['orders.status', 'orders.created_at', 'email_log.at', 'carts.email', 'visitas.day', 'tryon_log.at', 'promo_recipients.email', 'promo_recipients.status']);
const KEY_TEXT = 'VARCHAR(512)';

const NOW = "DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%d %H:%i:%s')";
const quote = (s) => `'${String(s).replace(/'/g, "''")}'`;
const pad = (n) => String(n).padStart(2, '0');

/** datetime()/date() de SQLite: texto "YYYY-MM-DD HH:MM:SS" en UTC. */
export function sqliteDatetime(base, mods = [], now = new Date()) {
  if (base === null || base === undefined) return null;
  let d;
  if (String(base).toLowerCase() === 'now') d = new Date(now);
  else {
    const m = String(base).match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2})(:\d{2})?(?:\.\d+)?Z?)?$/);
    if (!m) return null;
    d = new Date(`${m[1]}T${m[2] || '00:00'}${m[3] || ':00'}Z`);
  }
  for (const raw of mods) {
    const mod = String(raw).trim().toLowerCase();
    const n = mod.match(/^([+-]?[\d.]+) +(second|minute|hour|day)s?$/);
    if (n) d = new Date(d.getTime() + Number(n[1]) * { second: 1e3, minute: 6e4, hour: 36e5, day: 864e5 }[n[2]]);
    else if (mod === 'start of day') d.setUTCHours(0, 0, 0, 0);
    else throw new Error(`Fecha: modificador sin traducir a MySQL: "${raw}"`);
  }
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

/** Fin de un texto entre comillas que empieza en i. */
function endQuote(sql, i) {
  let j = i + 1;
  while (j < sql.length) { if (sql[j] === sql[i]) { if (sql[j + 1] === sql[i]) { j += 2; continue; } break; } j++; }
  return j + 1;
}
/** Aplica fn a las partes que están fuera de comillas. */
function outside(sql, fn) {
  let out = '', code = '', i = 0;
  while (i < sql.length) {
    if (sql[i] === "'" || sql[i] === '"' || sql[i] === '`') { out += fn(code); code = ''; const e = endQuote(sql, i); out += sql.slice(i, e); i = e; } else code += sql[i++];
  }
  return out + fn(code);
}
/** Posición del paréntesis que cierra el que abre en i. */
function closing(sql, i) {
  let depth = 0;
  for (let j = i; j < sql.length; j++) {
    if (sql[j] === "'" || sql[j] === '"' || sql[j] === '`') { j = endQuote(sql, j) - 1; continue; }
    if (sql[j] === '(') depth++;
    else if (sql[j] === ')' && --depth === 0) return j;
  }
  throw new Error('SQL con paréntesis sin cerrar: ' + sql.slice(0, 200));
}
function splitTop(s) {
  const parts = []; let cur = '', depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "'" || s[i] === '"' || s[i] === '`') { const e = endQuote(s, i); cur += s.slice(i, e); i = e - 1; continue; }
    if (s[i] === '(') depth++; else if (s[i] === ')') depth--;
    if (s[i] === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += s[i];
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}
/** Reemplaza las llamadas a una función: fn(nombre, argumentos) devuelve el texto nuevo, o null para dejarla. */
function calls(sql, names, fn) {
  const re = new RegExp(`^(${names})\\s*\\(`, 'i');
  let out = '';
  for (let i = 0; i < sql.length;) {
    if (sql[i] === "'" || sql[i] === '"' || sql[i] === '`') { const e = endQuote(sql, i); out += sql.slice(i, e); i = e; continue; }
    const m = /[\w.]/.test(sql[i - 1] || '') ? null : sql.slice(i, i + 40).match(re);
    if (!m) { out += sql[i++]; continue; }
    const open = i + m[0].length - 1, end = closing(sql, open);
    const inner = calls(sql.slice(open + 1, end), names, fn);
    out += fn(m[1].toLowerCase(), splitTop(inner)) ?? `${sql.slice(i, open)}(${inner})`;
    i = end + 1;
  }
  return out;
}

const RESERVED = /(?<![\w.`])(key|rows|of)\b(?!\s*\()/g; // en minúscula son columnas o alias; KEY en mayúscula es SQL
const quoteNames = (sql) => outside(sql, (c) => c.replace(RESERVED, '`$1`').replace(/\.(key|rows|of)\b/g, '.`$1`'));

/** Definición de una columna. Devuelve también la clave foránea: MySQL ignora la que va pegada a la columna. */
function column(def, table, keys = []) {
  const [, rawName, type, tail] = def.match(/^[`"]?(\w+)[`"]?\s+(\w+)([\s\S]*)$/);
  const name = rawName.toLowerCase();
  let rest = tail, fk = '';
  const ref = rest.match(/\bREFERENCES\s+(\w+)\s*\((\w+)\)((?:\s+ON\s+(?:DELETE|UPDATE)\s+(?:CASCADE|RESTRICT|SET\s+NULL|NO\s+ACTION))*)/i);
  if (ref) { rest = rest.replace(ref[0], ''); fk = `FOREIGN KEY (\`${name}\`) REFERENCES ${ref[1]}(${ref[2]})${ref[3]}`; }
  const isKey = /\bPRIMARY\s+KEY\b|\bUNIQUE\b/i.test(rest) || keys.includes(name) || INDEXED.has(`${table}.${name}`);
  const t = { TEXT: isKey ? KEY_TEXT : 'LONGTEXT', INTEGER: 'BIGINT', REAL: 'DOUBLE', BLOB: 'LONGBLOB' }[type.toUpperCase()];
  if (!t) throw new Error(`Tipo de columna sin traducir a MySQL: ${type}`);
  rest = rest.replace(/DEFAULT\s+\(\s*datetime\(\s*'now'\s*\)\s*\)/gi, `DEFAULT (${NOW})`);
  // Los textos largos sólo aceptan un valor por defecto entre paréntesis.
  rest = rest.replace(/DEFAULT\s+('(?:[^']|'')*')/gi, 'DEFAULT ($1)');
  const auto = name === 'id' && t === 'BIGINT' && /PRIMARY\s+KEY/i.test(rest) && !/\bCHECK\b/i.test(rest) ? ' AUTO_INCREMENT' : '';
  return { sql: `\`${name}\` ${t}${auto}${rest}`.trim(), fk };
}

function createTable(sql) {
  const [head, name] = sql.match(/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)\s*/i);
  const table = name.toLowerCase();
  const open = sql.indexOf('(', head.length - 1);
  const parts = splitTop(sql.slice(open + 1, closing(sql, open)));
  const isTableKey = (p) => /^(PRIMARY\s+KEY|UNIQUE)\s*\(/i.test(p);
  const tableKeys = parts.filter(isTableKey);
  const colsOf = (p) => p.match(/\(([^)]*)\)/)[1].split(',').map((x) => x.trim().toLowerCase());
  const keys = tableKeys.flatMap(colsOf);
  const cols = [], fks = [];
  for (const p of parts) {
    if (isTableKey(p)) continue;
    const c = column(p, table, keys);
    cols.push(c.sql);
    if (c.fk) fks.push(c.fk);
    if (/PRIMARY\s+KEY/i.test(p)) PKS[table] = [p.match(/^\W?(\w+)/)[1].toLowerCase()];
  }
  const pk = tableKeys.find((p) => /^PRIMARY/i.test(p));
  if (pk) PKS[table] = colsOf(pk);
  return `CREATE TABLE IF NOT EXISTS ${table} (${[...cols, ...tableKeys.map(quoteNames), ...fks].join(', ')}) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`;
}

/** Parte fija de la traducción. Devuelve { sql, dates, skip, index }: las fechas se calculan en cada uso (render). */
function compile(source) {
  let s = source.trim().replace(/;\s*$/, '');
  const info = s.match(/^PRAGMA\s+table_info\s*\(\s*(\w+)\s*\)/i);
  if (info) return { sql: `SELECT column_name AS name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = '${info[1].toLowerCase()}' ORDER BY ordinal_position` };
  const master = s.match(/^SELECT\s+name\s+FROM\s+sqlite_master\s+WHERE\s+type\s*=\s*'table'\s+AND\s+name\s*=\s*('\w+'|\?)\s*$/i);
  if (master) return { sql: `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ${master[1]}` };
  if (/^PRAGMA\b/i.test(s)) return { skip: true };
  if (/^BEGIN\b/i.test(s)) return { sql: 'START TRANSACTION' };
  if (/^CREATE\s+TABLE\b/i.test(s)) return { sql: createTable(s) };
  const index = s.match(/^CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)\s+ON\s+(\w+)/i);
  if (index) return { sql: s.replace(/\s+IF\s+NOT\s+EXISTS/i, ''), index: { name: index[1], table: index[2] } };
  const add = s.match(/^ALTER\s+TABLE\s+(\w+)\s+ADD\s+COLUMN\s+([\s\S]+)$/i);
  if (add) { const c = column(add[2], add[1].toLowerCase()); return { sql: `ALTER TABLE ${add[1]} ADD COLUMN ${c.sql}${c.fk ? `, ADD ${c.fk}` : ''}` }; }

  s = quoteNames(s);
  // En "INSERT … ON CONFLICT(x) DO UPDATE", el valor que se quiso guardar es excluded.x; en MySQL, VALUES(x).
  s = s.replace(/\bON\s+CONFLICT\s*\([^)]*\)\s*DO\s+UPDATE\s+SET\b/i, 'ON DUPLICATE KEY UPDATE');
  s = outside(s, (c) => c.replace(/\bexcluded\.(\w+)/gi, 'VALUES(`$1`)'));
  s = s.replace(/\bexcluded\.`(\w+)`/gi, 'VALUES(`$1`)');
  const ins = s.match(/^INSERT\s+OR\s+(IGNORE|REPLACE)\s+INTO\s+(\w+)\s*(?:\(([^)]*)\)\s*VALUES)?/i);
  if (ins) {
    const pk = PKS[ins[2].toLowerCase()] || ['id'];
    const cols = (ins[3] || '').split(',').map((x) => x.trim().replace(/`/g, '')).filter(Boolean);
    const upd = ins[1].toUpperCase() === 'REPLACE' ? cols.filter((c) => !pk.includes(c.toLowerCase())) : [];
    if (ins[1].toUpperCase() === 'REPLACE' && !cols.length) throw new Error('INSERT OR REPLACE necesita la lista de columnas.');
    // Sin INSERT IGNORE: además de los repetidos, taparía cualquier otro error.
    s = s.replace(/^INSERT\s+OR\s+\w+\s+INTO/i, 'INSERT INTO') + ' ON DUPLICATE KEY UPDATE '
      + (upd.length ? upd.map((c) => `\`${c}\` = VALUES(\`${c}\`)`).join(', ') : `\`${pk[0]}\` = ${ins[2]}.\`${pk[0]}\``);
  }
  if (/\b(ON\s+CONFLICT|RETURNING|strftime|julianday)\b/i.test(outside(s, (c) => c).replace(/'(?:[^']|'')*'/g, ''))) throw new Error('SQL sin traducir a MySQL: ' + s.slice(0, 200));

  s = calls(s, 'max|min|group_concat|json_extract', (name, args) => {
    if (name === 'group_concat') return `GROUP_CONCAT(${args[0]}${args[1] ? ` SEPARATOR ${args[1]}` : ''})`;
    if (name === 'json_extract') return `JSON_UNQUOTE(JSON_EXTRACT(NULLIF(${args[0]}, ''), ${args[1]}))`;
    return args.length > 1 ? `${name === 'max' ? 'GREATEST' : 'LEAST'}(${args.join(', ')})` : null;
  });
  // LIKE sin distinguir mayúsculas, como en SQLite (las columnas comparan exacto).
  s = outside(s, (c) => c.replace(/\b(NOT\s+)?LIKE\b/gi, (_, not) => `COLLATE utf8mb4_general_ci ${not ? 'NOT ' : ''}LIKE`).replace(/\bAS\s+INTEGER\b/gi, 'AS SIGNED'));
  // MySQL no deja leer en una subconsulta la tabla que se está modificando, ni usar LIMIT ahí: va por una tabla intermedia.
  if (/^(UPDATE|DELETE)\b/i.test(s)) {
    let n = 0;
    s = calls(s, 'in', (_, args) => (/^SELECT\b/i.test(args[0]) ? `IN (SELECT * FROM (${args.join(', ')}) AS sub${++n})` : null));
  }
  // Fechas: con textos fijos o parámetros se calculan acá; date(columna) es el principio del texto.
  const dates = [];
  s = calls(s, 'datetime|date', (name, args) => {
    const fixed = args.every((a) => a === '?' || /^'(?:[^']|'')*'$/.test(a));
    if (fixed) { dates.push({ name, args }); return `\u0001${dates.length - 1}\u0001${args.filter((a) => a === '?').map(() => '?').join('')}\u0001`; }
    if (name === 'date' && args.length === 1) return `LEFT(${args[0]}, 10)`;
    throw new Error(`Fecha sin traducir a MySQL: ${name}(${args.join(', ')})`);
  });
  return { sql: s, dates };
}

const cache = new Map();
/** Traduce una sentencia con sus parámetros. Devuelve { sql, params, skip, index }. */
export function translate(source, values = []) {
  let c = cache.get(source);
  if (!c) { c = compile(String(source)); if (cache.size > 1000) cache.clear(); cache.set(source, c); }
  if (c.skip) return { skip: true, sql: '', params: [] };
  let n = 0, out = '';
  const params = [], { sql } = c;
  for (let i = 0; i < sql.length;) {
    if (sql[i] === "'" || sql[i] === '"' || sql[i] === '`') { const e = endQuote(sql, i); out += sql.slice(i, e); i = e; continue; }
    if (sql[i] === '\u0001') {
      const e = sql.indexOf('\u0001', i + 1), d = c.dates[Number(sql.slice(i + 1, e))];
      const [base, ...mods] = d.args.map((a) => (a === '?' ? values[n++] : a.slice(1, -1).replace(/''/g, "'")));
      const t = sqliteDatetime(base, mods);
      out += t === null ? 'NULL' : quote(d.name === 'date' ? t.slice(0, 10) : t);
      i = sql.indexOf('\u0001', e + 1) + 1; continue;
    }
    if (sql[i] === '?') {
      if (n >= values.length) throw new Error('Faltan parámetros en: ' + sql.slice(0, 200));
      const v = values[n++];
      // Los números van escritos en la consulta: como parámetro viajan con decimales y LIMIT los rechaza.
      if (v === null || v === undefined) out += 'NULL';
      else if (typeof v === 'number') { if (!Number.isFinite(v)) out += 'NULL'; else out += v < 0 ? `(${v})` : String(v); }
      else { out += '?'; params.push(v); }
      i++; continue;
    }
    out += sql[i++];
  }
  if (n !== values.length) throw new Error('Sobran parámetros en: ' + sql.slice(0, 200));
  return { sql: out, params, index: c.index };
}
