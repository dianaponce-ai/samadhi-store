// Vercel: toda la API de la tienda (/api/*) y las fotos subidas (/uploads/*) corren en esta función.
// La vidriera y el panel son archivos estáticos (los arma `npm run build:vercel` en dist/site).
import { waitUntil } from '@vercel/functions';
import { app } from '../server/app.js';
import { runJobs } from '../server/lib/jobs.js';
import { syncNow, linceSettings } from '../server/integrations/dragonfish.js';
import { config } from '../server/lib/config.js';
import { getSetting, setSetting } from '../server/lib/db.js';

// Sin servidor encendido todo el día, las tareas automáticas (recordatorios, cancelar pedidos impagos,
// leer stock de Lince) corren aprovechando las visitas: como mucho cada 10 minutos, después de responder.
function maybeRunJobs() {
  const state = getSetting('_jobs');
  const now = Date.now();
  if (now - (Number(state.at) || 0) < 10 * 60e3) return;
  setSetting('_jobs', { at: now });
  waitUntil((async () => {
    try { await runJobs(); } catch (e) { console.error('[tareas]', e.message); }
    if (config.lince.mode === 'directo') {
      const every = Math.max(5, Number(linceSettings().autoMinutes) || 30) * 60e3;
      const l = getSetting('_lince_auto');
      if (now - (Number(l.at) || 0) >= every) {
        setSetting('_lince_auto', { at: now });
        try { await syncNow('automática'); } catch (e) { console.error('[lince]', e.message); }
      }
    }
  })());
}

// La tienda se mudó a Hostinger. Desde que esto se publica, la de Vercel sólo se puede mirar: no toma pedidos ni cambios y no
// corre tareas, para que nada quede en la base vieja (el dominio tarda en cambiar para todas). Los avisos de Mercado Pago
// reciben 503 y se repiten solos hasta que contesta la tienda nueva. Las vistas previas siguen funcionando igual.
const MUDADA = process.env.VERCEL_ENV === 'production';

export default function handler(req, res) {
  if (MUDADA) {
    const lee = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (lee && !req.url.startsWith('/api/cron')) return app(req, res);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Retry-After', '600');
    return res.end(JSON.stringify({ error: 'Estamos mejorando la tienda. Probá de nuevo en unos minutos.' }));
  }
  // Vercel Cron (una vez por día) también dispara las tareas.
  if (req.url.startsWith('/api/cron')) {
    if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) { res.statusCode = 401; return res.end(); }
    setSetting('_jobs', { at: 0 });
    maybeRunJobs();
    res.setHeader('Content-Type', 'application/json');
    return res.end('{"ok":true}');
  }
  // La alarma del panel pregunta cada 20 segundos: no dispara tareas, para no despertar la base cada vez.
  if (!req.url.startsWith('/api/admin/orders/new')) try { maybeRunJobs(); } catch (e) { console.error('[tareas]', e.message); }
  return app(req, res);
}
