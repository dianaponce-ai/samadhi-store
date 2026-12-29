// Abre, desde una prueba, la misma base que usa la tienda: el archivo SQLite o la MySQL de scripts/probar-mysql.js.
import { DatabaseSync } from 'node:sqlite';
import { openMysql } from '../server/lib/my-sync.js';

export function abrirBase(file) {
  const e = process.env;
  if (!e.DB_HOST) return new DatabaseSync(file);
  return { ...openMysql({ host: e.DB_HOST, port: Number(e.DB_PORT), user: e.DB_USER, password: e.DB_PASSWORD, database: e.DB_NAME }), close() {} };
}
