import { config } from './lib/config.js';
import { app } from './app.js';
import { startJobs } from './lib/jobs.js';
import { startLince } from './integrations/dragonfish.js';

startJobs();
startLince();
app.listen(config.port, () => {
  console.log(`Samadhi Style en ${config.publicUrl} (puerto ${config.port})`);
  if (config.mp.mock) console.log('· Mercado Pago en modo prueba: falta MP_ACCESS_TOKEN.');
  if (config.andreani.mock) console.log('· Andreani en modo prueba: faltan las credenciales.');
  console.log(`· Lince: ${{ directo: 'conectado directo a Dragonfish', agente: 'esperando al agente del local', prueba: 'modo prueba (sin credenciales)' }[config.lince.mode]}.`);
  if (config.ephemeralSecret) console.log('· Falta SESSION_SECRET: las sesiones del panel se cierran al reiniciar.');
});
