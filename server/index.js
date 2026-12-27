// Servidor propio (Hostinger u otro con disco). En Vercel arranca api/index.js.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { config } from './lib/config.js';

// Primer arranque después de una mudanza: con MIGRAR_DESDE (dirección postgres:// de la base anterior) y sin archivo
// de datos todavía, se copia todo antes de abrir la tienda. Si la copia falla no arranca: abrir con el catálogo
// inicial mezclaría pedidos nuevos con una base incompleta.
const dbFile = process.env.DB_FILE || path.join(config.dataDir, 'samadhi.db');
if (process.env.MIGRAR_DESDE && !existsSync(dbFile)) {
  const { migrar } = await import('../scripts/migrar-desde-postgres.js');
  await migrar(process.env.MIGRAR_DESDE.trim(), path.resolve(dbFile));
}

// La base se abre al importar estos módulos: por eso van después de la copia.
const { dbKind } = await import('./lib/db.js');
const { mpKeys } = await import('./lib/mp-keys.js');
const { correoKeys } = await import('./lib/correo-keys.js');
const { app } = await import('./app.js');
const { startJobs } = await import('./lib/jobs.js');
const { startLince } = await import('./integrations/dragonfish.js');

startJobs();
startLince();
app.listen(config.port, () => {
  console.log(`Samadhi Style en ${config.publicUrl} (puerto ${config.port})`);
  console.log(`· Base de datos: ${dbKind === 'archivo' ? path.resolve(dbFile) : dbKind}.`);
  if (mpKeys.mock) console.log('· Mercado Pago en modo prueba: falta el Access Token (Panel → Pagos).');
  if (!correoKeys.connected) console.log('· Correo Argentino: se cotiza con la lista de precios. Faltan las claves de MiCorreo (Panel → Envíos).');
  console.log(`· Lince: ${{ directo: 'conectado directo a Dragonfish', agente: 'esperando al agente del local', prueba: 'modo prueba (sin credenciales)' }[config.lince.mode]}.`);
  if (config.ephemeralSecret) console.log('· Falta SESSION_SECRET: las sesiones del panel se cierran al reiniciar.');
});
