import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Todo lo que hace falta para que el panel se instale como app en Android
// (PWA) y, si se publica en Google Play, para enlazar la app con el dominio (TWA).
// Estas rutas son públicas: el navegador las pide sin la sesión del panel.

const ICON_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'static', 'icons');
const ICONS = new Map(fs.readdirSync(ICON_DIR).filter((f) => f.endsWith('.png')).map((f) => [f, fs.readFileSync(path.join(ICON_DIR, f))]));
export const THEME_COLOR = '#1f8a5b';
const SW_VERSION = 'v1';

export function manifest() {
  return {
    id: '/',
    name: 'Recuerdiko',
    short_name: 'Recuerdiko',
    description: 'Confirmaciones de citas por WhatsApp',
    lang: 'es',
    start_url: '/?source=app',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#f6f7fb',
    theme_color: THEME_COLOR,
    categories: ['productivity', 'business', 'medical'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}

// El panel lleva datos de pacientes: nunca se guarda en caché. El service worker
// solo guarda la página "sin conexión" y los iconos.
export const SERVICE_WORKER = `
const CACHE = 'recuerdiko-${SW_VERSION}';
const SHELL = ['/offline', '/icons/icon-192.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('/offline')));
    return;
  }
  if (new URL(req.url).pathname.startsWith('/icons/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
  }
});
`;

export function icon(name) {
  return ICONS.get(name) || null;
}

// Digital Asset Links: le dice a Android que la app de Google Play y este dominio
// son del mismo dueño, para que la app abra el panel a pantalla completa (sin barra
// del navegador). Se configura con ANDROID_PACKAGE y ANDROID_CERT_SHA256.
export function assetLinks(android) {
  if (!android.packageName || !android.certFingerprints.length) return [];
  return [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: android.packageName, sha256_cert_fingerprints: android.certFingerprints },
  }];
}

// Etiquetas para el <head> de cualquier página de la app.
export const HEAD_TAGS = `<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="${THEME_COLOR}">
<link rel="icon" href="/icons/icon-192.png" type="image/png">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">`;

export const REGISTER_SW = `<script>if('serviceWorker' in navigator)addEventListener('load',()=>navigator.serviceWorker.register('/sw.js'));</script>`;

const PAGE_CSS = `
:root{--bg:#f6f7fb;--card:#fff;--ink:#1c2233;--ink-2:#5b6478;--line:#e3e6ef;--brand:#1f8a5b;--bad:#b3261e;--bad-bg:#fbe9e7;
  --ease:cubic-bezier(.22,.75,.2,1);--shadow:0 1px 1px rgba(28,34,51,.04),0 2px 4px rgba(28,34,51,.04),0 6px 12px rgba(28,34,51,.04)}
@media (prefers-color-scheme:dark){:root{--bg:#12151d;--card:#1a1e29;--ink:#e7eaf2;--ink-2:#9aa3b8;--line:#2a3040;--brand:#4fb386;--bad:#e38178;--bad-bg:#3a201e}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px 20px;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--ink)}
.card{width:100%;max-width:380px;background:var(--card);border-radius:16px;padding:28px 24px;box-shadow:var(--shadow);animation:in .25s var(--ease) both}
.logo{width:56px;height:56px;border-radius:14px;display:block;margin-bottom:16px}
h1{font-size:24px;line-height:1.1;margin:0 0 6px}
p{margin:0 0 20px;color:var(--ink-2)}
label{display:block;font-size:14px;font-weight:600;margin-bottom:6px}
input{width:100%;min-height:48px;padding:0 14px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font:inherit;font-size:17px}
input:focus{outline:2px solid var(--brand);outline-offset:1px}
.btn{display:flex;width:100%;justify-content:center;align-items:center;min-height:52px;margin-top:16px;padding:0 20px;border:0;border-radius:12px;
  background:var(--brand);color:#fff;font:inherit;font-size:17px;font-weight:600;cursor:pointer;text-decoration:none;
  transition:transform .15s var(--ease)}
.btn:active{transform:scale(.96) translateY(1px)}
.error{margin:0 0 16px;padding:10px 14px;border-radius:10px;background:var(--bad-bg);color:var(--bad);font-size:15px;animation:shake .38s var(--ease)}
.error + label + input{border-color:var(--bad)}
@keyframes in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes shake{0%,100%{transform:none}20%{transform:translateX(-6px)}40%{transform:translateX(6px)}60%{transform:translateX(-4px)}80%{transform:translateX(4px)}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`;

const page = (title, body) => `<!doctype html>
<html lang="es"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
${HEAD_TAGS}
<style>${PAGE_CSS}</style>
</head><body><main class="card">
<img class="logo" src="/icons/icon-192.png" alt="">
${body}
</main>${REGISTER_SW}</body></html>`;

export function renderLogin({ error } = {}) {
  return page('Entrar · Recuerdiko', `
<h1>Recuerdiko</h1>
<p>Entra para ver las confirmaciones de tus citas. Solo tendrás que hacerlo una vez en este móvil.</p>
<form method="post" action="/entrar">
  ${error ? `<div class="error" role="alert">${error}</div>` : ''}
  <label for="password">Contraseña del panel</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
  <button class="btn">Entrar al panel</button>
</form>`);
}

export function renderOffline() {
  return page('Sin conexión · Recuerdiko', `
<h1>Sin conexión</h1>
<p>Recuerdiko necesita internet para enseñarte las citas al día. Los recordatorios se siguen enviando aunque tu móvil esté desconectado.</p>
<a class="btn" href="/">Volver a intentarlo</a>`);
}
