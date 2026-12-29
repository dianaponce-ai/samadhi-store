// Corre las pruebas de la tienda contra MySQL o MariaDB, con una base nueva por archivo (la crea y la borra).
// Uso: TEST_MYSQL='{"host":"127.0.0.1","port":3306,"user":"prueba","password":"…"}' node scripts/probar-mysql.js [test/uno.test.js …]
// El usuario tiene que poder crear bases. Nunca apuntarlo al servidor de la tienda.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import mysql from 'mysql2/promise';

const server = JSON.parse(process.env.TEST_MYSQL);
const files = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync('test').filter((f) => f.endsWith('.test.js')).map((f) => `test/${f}`);
const admin = await mysql.createConnection({ ...server, allowPublicKeyRetrieval: true });
let failed = 0;
const one = async (file, i) => {
  const name = `samadhi_prueba_${process.pid}_${i}`;
  await admin.query(`CREATE DATABASE ${name}`);
  const env = { ...process.env, DB_HOST: server.host, DB_PORT: String(server.port || 3306), DB_USER: server.user, DB_PASSWORD: server.password || '', DB_NAME: name };
  const out = await new Promise((res) => { const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--test', file], { env }); let o = ''; p.stdout.on('data', (d) => (o += d)); p.stderr.on('data', (d) => (o += d)); p.on('exit', (c) => res({ c, o })); });
  await admin.query(`DROP DATABASE ${name}`);
  const n = (k) => Number(out.o.match(new RegExp(`(?:#|ℹ) ${k} (\\d+)`))?.[1] || 0);
  console.log(`${out.c ? '✗' : '✓'} ${file}: ${n('pass')} bien, ${n('fail')} mal`);
  if (out.c) { failed++; console.log(out.o.split('\n').filter((l) => !/^\s*(duration_ms|type:|\.\.\.|---)/.test(l)).slice(0, Number(process.env.LINEAS) || 80).join('\n')); }
};
const queue = files.map((f, i) => [f, i]);
await Promise.all(Array.from({ length: 4 }, async () => { for (let x; (x = queue.shift());) await one(...x); }));
await admin.end();
process.exit(failed ? 1 : 0);
