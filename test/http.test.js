import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { openDb } from '../src/db.js';
import { loadConfig } from '../src/config.js';
import { ReminderService } from '../src/service.js';
import { createApp } from '../src/app.js';
import { FakeCalendar, FakeWhatsApp, event, buttonWebhook } from './fakes.js';

async function boot(env = {}) {
  const config = loadConfig({ skipDotEnv: true, DASHBOARD_PASSWORD: 'secreto', WHATSAPP_APP_SECRET: 'appsecret', WHATSAPP_VERIFY_TOKEN: 'verifica', DRY_RUN: 'false', ...env });
  const store = openDb(':memory:');
  const start = new Date(Date.now() + 5 * 3600_000).toISOString();
  const calendar = new FakeCalendar([event('e1', 'Ana García 612345678', start)]);
  const whatsapp = new FakeWhatsApp();
  const service = new ReminderService({ config, store, calendar, whatsapp });
  const server = http.createServer(createApp({ config, store, calendar, service }));
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { config, store, calendar, whatsapp, service, server, base };
}
const auth = { Authorization: `Basic ${Buffer.from('admin:secreto').toString('base64')}` };

test('panel protegido, webhook verificado y firmado', async (t) => {
  const app = await boot();
  t.after(() => app.server.close());

  assert.equal((await fetch(`${app.base}/`)).status, 401);
  await app.service.tick();
  const page = await (await fetch(`${app.base}/`, { headers: auth })).text();
  assert.match(page, /Ana García/);
  assert.match(page, /Esperando respuesta/);
  assert.doesNotMatch(page, /612345678/); // el teléfono se muestra enmascarado

  const v = await fetch(`${app.base}/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verifica&hub.challenge=123`);
  assert.equal(await v.text(), '123');
  assert.equal((await fetch(`${app.base}/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=mal&hub.challenge=1`)).status, 403);

  const msg = app.whatsapp.sent[0];
  const body = JSON.stringify(buttonWebhook({ from: '34612345678', contextId: msg.id, payload: `CONFIRM:${msg.appointmentId}` }));
  const bad = await fetch(`${app.base}/webhooks/whatsapp`, { method: 'POST', body, headers: { 'x-hub-signature-256': 'sha256=00' } });
  assert.equal(bad.status, 401);
  const sig = 'sha256=' + crypto.createHmac('sha256', 'appsecret').update(body).digest('hex');
  const ok = await fetch(`${app.base}/webhooks/whatsapp`, { method: 'POST', body, headers: { 'x-hub-signature-256': sig } });
  assert.equal(ok.status, 200);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(app.store.getByEventId('e1').status, 'confirmed');
});

test('acciones del panel exigen token CSRF', async (t) => {
  const app = await boot();
  t.after(() => app.server.close());
  await app.service.tick();
  const page = await (await fetch(`${app.base}/`, { headers: auth })).text();
  const csrf = page.match(/name="csrf" value="([^"]+)"/)[1];
  const post = (path, token) => fetch(`${app.base}${path}`, { method: 'POST', redirect: 'manual', headers: { ...auth, 'Content-Type': 'application/x-www-form-urlencoded' }, body: `csrf=${token}` });
  assert.equal((await post('/appointments/1/cancel', 'falso')).status, 403);
  const r = await post('/appointments/1/cancel', csrf);
  assert.equal(r.status, 303);
  assert.equal(app.store.getById(1).status, 'cancelled');
  assert.equal(app.calendar.events.get('e1').summary, '❌ Ana García 612345678');
});

test('política de privacidad pública', async (t) => {
  const app = await boot();
  t.after(() => app.server.close());
  const res = await fetch(`${app.base}/privacidad`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Política de privacidad/);
});

test('registro del número cuando Meta da 133010', async (t) => {
  const app = await boot();
  t.after(() => app.server.close());
  app.whatsapp.fail = 'WhatsApp 400 (133010): Account not registered';
  await app.service.tick();
  const page = await (await fetch(`${app.base}/`, { headers: auth })).text();
  assert.match(page, /no está registrado/);
  const csrf = page.match(/name="csrf" value="([^"]+)"/)[1];
  const bad = await fetch(`${app.base}/whatsapp/register`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/x-www-form-urlencoded' }, body: `csrf=${csrf}&pin=12`, redirect: 'manual' });
  assert.match(bad.headers.get('location'), /bad_pin/);
  const ok = await fetch(`${app.base}/whatsapp/register`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/x-www-form-urlencoded' }, body: `csrf=${csrf}&pin=123456`, redirect: 'manual' });
  assert.match(ok.headers.get('location'), /registered/);
  assert.equal(app.whatsapp.registeredPin, '123456');
});

test('app instalable: manifest, service worker, iconos y enlace con Android', async (t) => {
  const app = await boot({ ANDROID_PACKAGE: 'com.recuerdiko.app', ANDROID_CERT_SHA256: 'aa:bb:cc' });
  t.after(() => app.server.close());
  const m = await (await fetch(`${app.base}/manifest.webmanifest`)).json();
  assert.equal(m.name, 'Recuerdiko');
  assert.equal(m.display, 'standalone');
  for (const i of m.icons) {
    const r = await fetch(`${app.base}${i.src}`);
    assert.equal(r.status, 200, i.src);
    assert.equal(r.headers.get('content-type'), 'image/png');
  }
  assert.match(await (await fetch(`${app.base}/sw.js`)).text(), /addEventListener\('fetch'/);
  assert.equal((await fetch(`${app.base}/offline`)).status, 200);
  assert.equal((await fetch(`${app.base}/icons/nada.png`)).status, 404);
  const links = await (await fetch(`${app.base}/.well-known/assetlinks.json`)).json();
  assert.equal(links[0].target.package_name, 'com.recuerdiko.app');
  assert.deepEqual(links[0].target.sha256_cert_fingerprints, ['AA:BB:CC']);
  const page = await (await fetch(`${app.base}/`, { headers: auth })).text();
  assert.match(page, /rel="manifest"/);
});

test('entrar con contraseña deja una sesión guardada', async (t) => {
  const app = await boot();
  t.after(() => app.server.close());
  const html = { Accept: 'text/html' };
  const anon = await fetch(`${app.base}/`, { headers: html, redirect: 'manual' });
  assert.equal(anon.status, 303);
  assert.equal(anon.headers.get('location'), '/entrar');
  assert.match(await (await fetch(`${app.base}/entrar`)).text(), /Contraseña del panel/);

  const login = (password) => fetch(`${app.base}/entrar`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `password=${password}` });
  const bad = await login('mala');
  assert.equal(bad.status, 401);
  assert.match(await bad.text(), /no es la del panel/);

  const ok = await login('secreto');
  assert.equal(ok.status, 303);
  const cookie = ok.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Max-Age=15552000/);
  const session = { Cookie: cookie.split(';')[0], ...html };
  const page = await fetch(`${app.base}/`, { headers: session });
  assert.equal(page.status, 200);
  const csrf = (await page.text()).match(/name="csrf" value="([^"]+)"/)[1];

  const out = await fetch(`${app.base}/salir`, { method: 'POST', redirect: 'manual', headers: { ...session, 'Content-Type': 'application/x-www-form-urlencoded' }, body: `csrf=${csrf}` });
  assert.match(out.headers.get('set-cookie'), /Max-Age=0/);

  for (let i = 0; i < 10; i++) await login('mala');
  assert.equal((await login('secreto')).status, 429);
});
