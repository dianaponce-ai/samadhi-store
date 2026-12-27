// Servidor propio (Hostinger u otro con disco). En Vercel arranca api/index.js.
import { config } from './lib/config.js';

// Primer arranque después de una mudanza: con MIGRAR_DESDE (dirección postgres:// de la base anterior) se copia todo
// a MySQL antes de abrir la tienda, una sola vez. Si la copia falla no arranca: abrir con el catálogo inicial
// mezclaría pedidos nuevos con una base incompleta.
if (process.env.MIGRAR_DESDE) {
  const { migrarAlArrancar } = await import('../scripts/migrar-desde-postgres.js');
  await migrarAlArrancar(process.env.MIGRAR_DESDE.trim());
}

// Estos módulos leen la base al importarse: por eso van después de la copia.
const { dbKind } = await import('./lib/db.js');
const { mpKeys } = await import('./lib/mp-keys.js');
const { correoKeys } = await import('./lib/correo-keys.js');
const { app } = await import('./app.js');
const { startJobs } = await import('./lib/jobs.js');
const { emailsLimitados } = await import('./integrations/resend.js');
const { startLince } = await import('./integrations/dragonfish.js');

// En una copia de prueba (EMAILS_SOLO_A) no corren los recordatorios ni las promociones: eso lo hace la tienda en uso.
if (emailsLimitados()) console.log('· Copia de prueba: los emails sólo salen a EMAILS_SOLO_A y no corren las tareas automáticas.');
else startJobs();
startLince();
app.listen(config.port, () => {
  console.log(`Samadhi Style en ${config.publicUrl} (puerto ${config.port})`);
  console.log(`· Base de datos: ${dbKind}.`);
  if (mpKeys.mock) console.log('· Mercado Pago en modo prueba: falta el Access Token (Panel → Pagos).');
  if (!correoKeys.connected) console.log('· Correo Argentino: se cotiza con la lista de precios. Faltan las claves de MiCorreo (Panel → Envíos).');
  console.log(`· Lince: ${{ directo: 'conectado directo a Dragonfish', agente: 'esperando al agente del local', prueba: 'modo prueba (sin credenciales)' }[config.lince.mode]}.`);
  if (config.ephemeralSecret) console.log('· Falta SESSION_SECRET: las sesiones del panel se cierran al reiniciar.');
});
