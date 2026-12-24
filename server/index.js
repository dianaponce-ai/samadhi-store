import { config } from './lib/config.js';
import { mpKeys } from './lib/mp-keys.js';
import { correoKeys } from './lib/correo-keys.js';
import { app } from './app.js';
import { startJobs } from './lib/jobs.js';
import { startLince } from './integrations/dragonfish.js';

startJobs();
startLince();
app.listen(config.port, () => {
  console.log(`Samadhi Style en ${config.publicUrl} (puerto ${config.port})`);
  if (mpKeys.mock) console.log('· Mercado Pago en modo prueba: falta el Access Token (Panel → Pagos).');
  if (!correoKeys.connected) console.log('· Correo Argentino: se cotiza con la lista de precios. Faltan las claves de MiCorreo (Panel → Envíos).');
  console.log(`· Lince: ${{ directo: 'conectado directo a Dragonfish', agente: 'esperando al agente del local', prueba: 'modo prueba (sin credenciales)' }[config.lince.mode]}.`);
  if (config.ephemeralSecret) console.log('· Falta SESSION_SECRET: las sesiones del panel se cierran al reiniciar.');
});
