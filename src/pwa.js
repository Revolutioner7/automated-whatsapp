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
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:calc(24px + env(safe-area-inset-top)) 20px calc(24px + env(safe-area-inset-bottom));-webkit-tap-highlight-color:transparent;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--ink)}
.card{width:100%;max-width:380px;background:var(--card);border-radius:16px;padding:28px 24px;box-shadow:var(--shadow);animation:in .25s var(--ease) both}
.logo{width:56px;height:56px;border-radius:14px;display:block;margin-bottom:16px;animation:in .3s var(--ease) both}
.card > :not(.logo){animation:in .25s var(--ease) both}.card > h1{animation-delay:40ms}.card > p{animation-delay:80ms}.card > form,.card > a{animation-delay:120ms}
h1{font-size:24px;line-height:1.1;margin:0 0 6px}
p{margin:0 0 20px;color:var(--ink-2)}
label{display:block;font-size:14px;font-weight:600;margin-bottom:6px}
.field{position:relative}
input{width:100%;min-height:52px;padding:0 52px 0 14px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font:inherit;font-size:17px}
input:focus{outline:2px solid var(--brand);outline-offset:1px}
.btn{display:flex;width:100%;justify-content:center;align-items:center;min-height:52px;margin-top:16px;padding:0 20px;border:0;border-radius:12px;
  background:var(--brand);color:#fff;font:inherit;font-size:17px;font-weight:600;cursor:pointer;text-decoration:none;
  transition:transform .15s var(--ease)}
.btn:active{transform:scale(.96) translateY(1px)}
.btn.busy{opacity:.85;cursor:progress}
.btn.busy::before{content:"";width:16px;height:16px;margin-right:10px;border-radius:50%;border:2px solid currentColor;border-right-color:transparent;animation:spin .7s linear infinite}
.eye{position:absolute;right:4px;top:4px;width:44px;height:44px;border:0;border-radius:8px;background:transparent;color:var(--ink-2);cursor:pointer;display:grid;place-items:center}
.eye:active{transform:scale(.95)}
.eye svg{grid-area:1/1;width:22px;height:22px;transition:opacity .2s var(--ease),filter .2s var(--ease),transform .2s var(--ease)}
.eye .off,.eye[aria-pressed="true"] .on{opacity:0;filter:blur(4px);transform:scale(.8)}
.eye[aria-pressed="true"] .off{opacity:1;filter:none;transform:none}
.error{margin:0 0 16px;padding:10px 14px;border-radius:10px;background:var(--bad-bg);color:var(--bad);font-size:15px;animation:shake .38s var(--ease)}
.error ~ .field input{border-color:var(--bad)}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes shake{0%,100%{transform:none}20%{transform:translateX(-6px)}40%{transform:translateX(6px)}60%{transform:translateX(-4px)}80%{transform:translateX(4px)}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`;

const page = (title, body) => `<!doctype html>
<html lang="es"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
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
  <div class="field">
    <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
    <button type="button" class="eye" aria-label="Mostrar contraseña" aria-pressed="false">
      <svg class="on" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>
      <svg class="off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.9 8.4 2 12 2 12s3.6 7 10 7a10 10 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>
    </button>
  </div>
  <button class="btn">Entrar al panel</button>
</form>
<script>
(() => {
  const f = document.querySelector('form'), i = f.querySelector('input'), eye = f.querySelector('.eye'), b = f.querySelector('.btn');
  eye.addEventListener('click', () => {
    const show = i.type === 'password';
    i.type = show ? 'text' : 'password';
    eye.setAttribute('aria-pressed', String(show));
    eye.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
    i.focus();
  });
  f.addEventListener('submit', () => { b.textContent = 'Entrando…'; b.classList.add('busy'); setTimeout(() => { b.disabled = true; }); });
})();
</script>`);
}

export function renderOffline() {
  return page('Sin conexión · Recuerdiko', `
<h1>Sin conexión</h1>
<p>Recuerdiko necesita internet para enseñarte las citas al día. Los recordatorios se siguen enviando aunque tu móvil esté desconectado.</p>
<a class="btn" href="/" onclick="this.classList.add('busy');this.textContent='Conectando…'">Volver a intentarlo</a>`);
}
