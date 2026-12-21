// Vercel: copia la vidriera (public/) y el panel (admin/) a dist/site para servirlos como archivos estáticos.
// La API corre en api/index.js. Uso: npm run build:vercel
import { cpSync, rmSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from '../server/lib/config.js';

const out = path.join(ROOT, 'dist/site');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(path.join(ROOT, 'public'), out, { recursive: true });
cpSync(path.join(ROOT, 'admin'), path.join(out, 'admin'), { recursive: true });
console.log('Vidriera y panel copiados a dist/site.');
