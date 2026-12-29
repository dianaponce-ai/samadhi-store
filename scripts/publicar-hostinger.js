// Publica la tienda en Hostinger con su API: sube un ZIP, arranca la instalación y espera a que termine.
// Lo corre .github/workflows/publicar.yml con cada cambio en main. Uso: node scripts/publicar-hostinger.js tienda.zip "qué cambió"
import fs from 'node:fs/promises';
import path from 'node:path';

const API = process.env.HOSTINGER_API || 'https://developers.hostinger.com';
const TOKEN = process.env.HOSTINGER_API_TOKEN;
const DOMAIN = process.env.HOSTINGER_DOMAIN || 'samadhistyle.com.ar';
const SITE = process.env.SITE_URL || `https://www.${DOMAIN}`;
const PAUSE = Number(process.env.PAUSA_MS || 5000);
const LIMIT = 15 * 60_000;
const CHUNK = 10 * 1024 * 1024;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, route, body) {
  // Sólo se reintentan las lecturas: repetir un POST podría arrancar dos instalaciones.
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(`${API}/api/hosting/v1${route}`, {
        method,
        headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(60_000),
      });
    } catch (e) {
      if (method === 'GET' && attempt < 3) { await wait(PAUSE); continue; }
      throw e;
    }
    if (res.ok) return res.json();
    if (method === 'GET' && attempt < 3 && (res.status >= 500 || res.status === 429)) { await wait(PAUSE); continue; }
    const err = new Error(`Hostinger respondió ${res.status} en ${method} ${route}: ${(await res.text()).slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
}

async function upload(site, name, data) {
  const cred = await api('POST', '/files/upload-urls', { username: site.username, domain: DOMAIN });
  const url = `${cred.url.replace(/\/$/, '')}/${encodeURIComponent(name)}?override=true`;
  const auth = { 'X-Auth': cred.auth_key, 'X-Auth-Rest': cred.rest_auth_key, 'Tus-Resumable': '1.0.0' };
  const start = await fetch(url, { method: 'POST', headers: { ...auth, 'Upload-Length': String(data.length), 'Upload-Offset': '0' } });
  if (start.status !== 201) throw new Error(`No se pudo empezar la subida (${start.status}).`);
  for (let offset = 0; offset < data.length; offset += CHUNK) {
    const res = await fetch(url, {
      method: 'PATCH',
      headers: { ...auth, 'Content-Type': 'application/offset+octet-stream', 'Upload-Offset': String(offset) },
      body: data.subarray(offset, offset + CHUNK),
    });
    if (res.status !== 204) throw new Error(`La subida se cortó en ${offset} de ${data.length} (${res.status}).`);
  }
}

async function main() {
  const [zip, message = 'Cambios de la tienda'] = process.argv.slice(2);
  if (!TOKEN) throw new Error('Falta HOSTINGER_API_TOKEN.');
  const data = await fs.readFile(zip);

  const list = await api('GET', `/websites?domain=${encodeURIComponent(DOMAIN)}&per_page=100`);
  const site = (list.data || []).find((w) => w.domain === DOMAIN);
  if (!site?.username) throw new Error(`No encontré ${DOMAIN} en la cuenta de Hostinger.`);
  const base = `/accounts/${encodeURIComponent(site.username)}/websites/${encodeURIComponent(DOMAIN)}/nodejs/builds`;

  // Se usa la configuración que ya tiene el sitio; las variables de entorno no se tocan.
  const saved = await api('GET', `${base}/settings`).catch((e) => { if (e.status === 404) return {}; throw e; });
  const s = saved.data || saved;

  console.log(`Subiendo ${(data.length / 1e6).toFixed(1)} MB…`);
  const name = path.basename(zip);
  await upload(site, name, data);

  const started = await api('POST', base, {
    node_version: s.node_version || 22,
    app_type: s.app_type || 'express',
    root_directory: s.root_directory || '.',
    output_directory: s.output_directory || null,
    build_script: s.build_script || null,
    entry_file: 'inicio.cjs',
    source_type: 'archive',
    source_options: { archive_path: name, message: message.split('\n')[0].slice(0, 72) },
  });
  const uuid = (started.data || started).uuid;
  if (!uuid) throw new Error('Hostinger no devolvió el número de la instalación.');
  console.log(`Instalación ${uuid} en marcha.`);

  const until = Date.now() + LIMIT;
  for (;;) {
    await wait(PAUSE);
    const builds = await api('GET', `${base}?per_page=50`);
    const state = (builds.data || []).find((b) => b.uuid === uuid)?.state;
    if (state === 'completed') break;
    if (state === 'failed') {
      const log = await api('GET', `${base}/${uuid}/logs`).catch(() => ({}));
      console.error(JSON.stringify(log.data || log).slice(-3000));
      throw new Error('La instalación falló en Hostinger.');
    }
    if (Date.now() > until) throw new Error('La instalación no terminó en 15 minutos.');
  }

  for (let i = 0; i < 24; i++) {
    const ok = await fetch(`${SITE}/api/catalog`, { signal: AbortSignal.timeout(20_000) })
      .then(async (r) => r.ok && (await r.json()).products?.length > 0).catch(() => false);
    if (ok) return console.log(`Publicado: ${SITE} responde.`);
    await wait(PAUSE);
  }
  throw new Error(`Se instaló, pero ${SITE} no responde.`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
