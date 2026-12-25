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

export default function handler(req, res) {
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
