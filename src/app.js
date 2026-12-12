import http from 'node:http';
import crypto from 'node:crypto';
import { renderDashboard } from './dashboard.js';
import { verifySignature } from './whatsapp.js';
import { renderPrivacy } from './privacy.js';

// Servidor HTTP sin dependencias. createApp devuelve el handler para poder probarlo.
export function createApp({ config, store, calendar, service, whatsapp = service.whatsapp }) {
  const csrfToken = crypto.createHmac('sha256', config.dashboardPassword || 'dev').update('csrf').digest('hex').slice(0, 32);

  function authorized(req) {
    if (!config.dashboardPassword) return true; // solo para desarrollo local
    const h = req.headers.authorization || '';
    if (!h.startsWith('Basic ')) return false;
    const [user, pass] = Buffer.from(h.slice(6), 'base64').toString().split(':');
    const a = Buffer.from(`${user}:${pass}`);
    const b = Buffer.from(`admin:${config.dashboardPassword}`);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...headers });
    res.end(body);
  };
  const redirect = (res, location) => send(res, 303, '', { Location: location });

  async function readBody(req, limit = 1_000_000) {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > limit) throw new Error('payload too large');
      chunks.push(c);
    }
    return Buffer.concat(chunks);
  }

  return async function handler(req, res) {
    const url = new URL(req.url, config.baseUrl);
    const p = url.pathname;
    try {
      if (p === '/healthz') return send(res, 200, 'ok');
      if (p === '/privacidad') return send(res, 200, renderPrivacy(config), { 'Content-Type': 'text/html; charset=utf-8' });

      // --- Webhook de WhatsApp (Meta) ---
      if (p === '/webhooks/whatsapp' && req.method === 'GET') {
        const q = url.searchParams;
        if (q.get('hub.mode') === 'subscribe' && config.whatsapp.verifyToken && q.get('hub.verify_token') === config.whatsapp.verifyToken) {
          return send(res, 200, q.get('hub.challenge') || '');
        }
        return send(res, 403, 'forbidden');
      }
      if (p === '/webhooks/whatsapp' && req.method === 'POST') {
        const raw = await readBody(req);
        if (!verifySignature(raw, req.headers['x-hub-signature-256'], config.whatsapp.appSecret)) return send(res, 401, 'bad signature');
        // Respondemos 200 enseguida; Meta reintenta si tardamos.
        send(res, 200, 'ok');
        service.handleWebhook(JSON.parse(raw.toString())).catch((err) => store.log(null, 'webhook_failed', err.message));
        return;
      }

      // --- Todo lo demás requiere contraseña ---
      if (!authorized(req)) return send(res, 401, 'Acceso restringido', { 'WWW-Authenticate': 'Basic realm="Citas", charset="UTF-8"' });

      if (p === '/' && req.method === 'GET') {
        const now = new Date();
        const from = new Date(now.getTime() - 12 * 3600_000).toISOString();
        const to = new Date(now.getTime() + config.syncDaysAhead * 24 * 3600_000).toISOString();
        const flashKey = url.searchParams.get('ok') || url.searchParams.get('error');
        const html = renderDashboard({
          appointments: store.listBetween(from, to).filter((a) => a.status !== 'removed'),
          config,
          googleConnected: calendar.isConnected(),
          lastTick: store.getSetting('last_tick'),
          log: store.recentLog(20),
          csrf: csrfToken,
          whatsappRegistered: !!store.getSetting('whatsapp_registered'),
          flash: flashKey ? { type: url.searchParams.get('error') ? 'error' : 'ok', text: FLASH[flashKey] || flashKey } : null,
          highlightId: Number(url.searchParams.get('id')) || null,
        });
        return send(res, 200, html, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      }

      if (p === '/auth/google' && req.method === 'GET') {
        const state = crypto.randomBytes(16).toString('hex');
        store.setSetting('oauth_state', state);
        return redirect(res, calendar.authUrl(state));
      }
      if (p === '/auth/google/callback' && req.method === 'GET') {
        const state = store.getSetting('oauth_state');
        if (!state || url.searchParams.get('state') !== state) return send(res, 400, 'Estado OAuth no válido');
        if (url.searchParams.get('error')) return redirect(res, '/?error=google_denied');
        await calendar.exchangeCode(url.searchParams.get('code'));
        store.setSetting('oauth_state', null);
        await service.tick();
        return redirect(res, '/?ok=google_connected');
      }

      if (req.method === 'POST') {
        const form = new URLSearchParams((await readBody(req, 10_000)).toString());
        if (form.get('csrf') !== csrfToken) return send(res, 403, 'CSRF');

        if (p === '/whatsapp/register') {
          const pin = (form.get('pin') || '').trim();
          if (!/^\d{6}$/.test(pin)) return redirect(res, '/?error=bad_pin');
          try {
            await whatsapp.register(pin);
            store.log(null, 'whatsapp_registered');
            store.setSetting('whatsapp_registered', true);
            return redirect(res, '/?ok=registered');
          } catch (err) {
            store.log(null, 'whatsapp_register_failed', err.message);
            return redirect(res, `/?error=${encodeURIComponent(err.message)}`);
          }
        }
        if (p === '/sync') {
          const r = await service.tick();
          return redirect(res, r.error ? `/?error=${encodeURIComponent(r.error)}` : '/?ok=synced');
        }
        const m = p.match(/^\/appointments\/(\d+)\/(send|confirm|cancel)$/);
        if (m) {
          const appt = store.getById(Number(m[1]));
          if (!appt) return send(res, 404, 'No encontrada');
          if (m[2] === 'send') {
            const ok = await service.sendReminder(appt);
            return redirect(res, ok ? `/?ok=sent&id=${appt.id}` : `/?error=send_failed&id=${appt.id}`);
          }
          const status = m[2] === 'confirm' ? 'confirmed' : 'cancelled';
          await service.setManualStatus(appt, status);
          return redirect(res, `/?ok=${status}&id=${appt.id}`);
        }
      }
      return send(res, 404, 'No encontrado');
    } catch (err) {
      console.error(err);
      store.log(null, 'http_error', err.message);
      if (!res.headersSent) send(res, 500, 'Error interno');
    }
  };
}

const FLASH = {
  google_connected: 'Google Calendar conectado. Ya estamos leyendo tus citas.',
  google_denied: 'No se ha dado permiso a Google Calendar.',
  synced: 'Calendario revisado.',
  sent: 'Recordatorio enviado.',
  send_failed: 'No se pudo enviar el recordatorio. Mira el error en la cita.',
  confirmed: 'Cita marcada como confirmada.',
  cancelled: 'Cita marcada como cancelada.',
  registered: 'Número registrado en WhatsApp. Ya puedes reenviar el recordatorio.',
  bad_pin: 'El PIN debe tener 6 cifras.',
};

export function startServer(deps) {
  const server = http.createServer(createApp(deps));
  server.listen(deps.config.port);
  return server;
}
