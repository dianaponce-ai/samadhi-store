// Arranque en Hostinger ("Entry file"). Algunos hostings abren la app con require(), que no admite los módulos de la
// tienda; con import() funciona de las dos formas.
import('./server/index.js').catch((e) => { console.error('La tienda no pudo arrancar:', e); process.exit(1); });
