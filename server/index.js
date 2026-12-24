import { config } from './lib/config.js';
import { mpKeys } from './lib/mp-keys.js';
import { app } from './app.js';
import { startJobs } from './lib/jobs.js';
import { startLince } from './integrations/dragonfish.js';

startJobs();
startLince();
app.listen(config.port, () => {
  console.log(`Samadhi Style en ${config.publicUrl} (puerto ${config.port})`);
  if (mpKeys.mock) console.log('· Mercado Pago en modo prueba: falta el Access Token (Panel → Pagos).');
  if (config.andreani.mock) console.log('· Andreani en modo prueba: faltan las credenciales.');
  console.log(`· Lince: ${{ directo: 'conectado directo a Dragonfish', agente: 'esperando al agente del local', prueba: 'modo prueba (sin credenciales)' }[config.lince.mode]}.`);
  if (config.ephemeralSecret) console.log('· Falta SESSION_SECRET: las sesiones del panel se cierran al reiniciar.');
});
