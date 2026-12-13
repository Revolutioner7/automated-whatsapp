import { HEAD_TAGS, REGISTER_SW } from './pwa.js';
import { formatDateParts, relativeWhen, sqliteUtc } from './parse.js';

const STATUS = {
  pending: { label: 'Pendiente de enviar', tone: 'neutral' },
  sent: { label: 'Esperando respuesta', tone: 'warn' },
  confirmed: { label: 'Confirmada', tone: 'ok' },
  cancelled: { label: 'Cancelada', tone: 'bad' },
  no_phone: { label: 'Sin teléfono', tone: 'muted' },
  failed: { label: 'Error al enviar', tone: 'bad' },
  removed: { label: 'Borrada del calendario', tone: 'muted' },
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const LOG = {
  tick: 'Calendario revisado',
  rescheduled: 'Cita movida en el calendario',
  reminder_sent: 'Recordatorio enviado',
  reminder_failed: 'No se pudo enviar el recordatorio',
  delivery_failed: 'WhatsApp no pudo entregar el mensaje',
  confirmed: 'El paciente confirmó',
  cancelled: 'El paciente canceló',
  confirmed_manual: 'Marcada como confirmada desde el panel',
  cancelled_manual: 'Marcada como cancelada desde el panel',
  unrecognized_reply: 'El paciente escribió un mensaje',
  ack_failed: 'No se pudo enviar el mensaje de respuesta',
  therapist_alerted: 'Aviso puesto en tu calendario',
  therapist_alert_failed: 'No se pudo poner el aviso en tu calendario',
  calendar_update_failed: 'No se pudo actualizar el calendario',
  tick_failed: 'Falló la revisión del calendario',
  whatsapp_registered: 'Número de WhatsApp registrado',
  whatsapp_register_failed: 'No se pudo registrar el número',
  whatsapp_subscribed: 'WhatsApp conectado',
  whatsapp_subscribe_failed: 'No se pudo conectar WhatsApp',
  webhook_failed: 'Error al recibir un mensaje de WhatsApp',
};

function maskPhone(p) {
  if (!p) return '—';
  return `+${p.slice(0, p.length - 9)} ${p.slice(-9, -6)} ••• ${p.slice(-3)}`;
}

export function renderDashboard({ appointments, config, googleConnected, lastTick, log, csrf, flash, highlightId, whatsappRegistered = false }) {
  const tz = config.timezone;
  const counts = appointments.reduce((a, x) => ((a[x.status] = (a[x.status] || 0) + 1), a), {});
  const now = new Date();
  const today = formatDateParts(now.toISOString(), tz).date;
  const tomorrow = formatDateParts(new Date(now.getTime() + 86400_000).toISOString(), tz).date;
  const dayLabel = (d) => (d === today ? `Hoy, ${d}` : d === tomorrow ? `Mañana, ${d}` : d);
  const names = new Map(appointments.map((a) => [a.id, a.patient_name]));
  const patients = appointments.filter((a) => a.status !== 'no_phone');
  const others = appointments.filter((a) => a.status === 'no_phone');
  const byDay = new Map();
  for (const a of patients) {
    const { date } = formatDateParts(a.start_at, tz);
    if (!byDay.has(date)) byDay.set(date, []);
    byDay.get(date).push(a);
  }
  let rowIndex = 0;
  const days = [...byDay].map(([day, items]) => `
    <section class="day">
      <h2>${esc(dayLabel(day))}</h2>
      <ul class="list">
        ${items.map((a) => row(a, tz, csrf, rowIndex++, a.id === highlightId, config)).join('')}
      </ul>
    </section>`).join('');

  const otherList = others.length ? `
    <details class="others">
      <summary>Eventos sin teléfono (${others.length}) · no reciben recordatorio</summary>
      <ul>${others.map((a) => { const p = formatDateParts(a.start_at, tz); return `<li><span>${esc(p.date)}, ${esc(p.time)}</span> ${esc(a.patient_name || 'Sin título')}</li>`; }).join('')}</ul>
    </details>` : '';

  const empty = `
    <div class="empty">
      <p>No hay citas con paciente en los próximos ${config.syncDaysAhead} días.</p>
      ${googleConnected
        ? `<form method="post" action="/sync"><input type="hidden" name="csrf" value="${csrf}"><button class="btn primary">Revisar el calendario ahora</button></form>`
        : `<a class="btn primary" href="/auth/google">Conectar Google Calendar</a>`}
    </div>`;

  return `<!doctype html>
<html lang="es"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Recuerdiko · Confirmaciones de citas</title>
${HEAD_TAGS}
<style>${CSS}</style>
</head><body>
<div class="ptr" aria-hidden="true"><span></span></div>
<header class="top">
  <div>
    <p class="brand"><span class="mark" aria-hidden="true">${ICON}</span>Recuerdiko</p>
    <h1>Confirmaciones de citas</h1>
    <p class="sub">${googleConnected ? 'Google Calendar conectado' : 'Google Calendar sin conectar'}
      · recordatorio ${config.reminderHoursBefore} h antes${config.dryRun ? ' · <strong class="dry">modo prueba: no se envía nada</strong>' : ''}</p>
  </div>
  <div class="actions">
    ${googleConnected ? '' : '<a class="btn primary" href="/auth/google">Conectar Google Calendar</a>'}
    <form method="post" action="/sync"><input type="hidden" name="csrf" value="${csrf}"><button class="btn" data-busy="Revisando el calendario…">Revisar el calendario ahora</button></form>
  </div>
</header>
${flash ? `<div class="flash ${flash.type}" role="status">${esc(flash.text)}</div>` : ''}
<div class="stats">
  ${stat('Confirmadas', counts.confirmed, 'ok')}
  ${stat('Esperando', counts.sent, 'warn')}
  ${stat('Canceladas', counts.cancelled, 'bad')}
  ${stat('Por enviar', counts.pending, 'muted')}
</div>
${!whatsappRegistered && appointments.some((a) => a.status === 'failed' && /133010/.test(a.last_error || '')) ? `
<div class="flash error" role="alert">Meta dice que el número de WhatsApp no está registrado.
  <form method="post" action="/whatsapp/register" class="register">
    <input type="hidden" name="csrf" value="${csrf}">
    <label>Elige un PIN de 6 cifras y guárdalo<input name="pin" inputmode="numeric" pattern="\\d{6}" maxlength="6" required></label>
    <button class="btn small">Registrar número</button>
  </form>
</div>` : ''}
<main>${patients.length ? days : empty}${otherList}</main>
<details class="log">
  <summary>Actividad reciente${lastTick ? ` · última revisión ${esc(new Date(lastTick.at).toLocaleString('es-ES', { timeZone: tz }))}` : ''}</summary>
  <ul>${log.map((l) => `<li><time>${esc(when(l.at, tz))}</time> ${esc(LOG[l.kind] || l.kind)}${names.get(l.appointment_id) ? ` · ${esc(names.get(l.appointment_id))}` : ''}${l.detail && /fail/.test(l.kind) ? ` · <span class="err">${esc(l.detail)}</span>` : ''}</li>`).join('') || '<li>Sin actividad todavía.</li>'}</ul>
</details>
<p class="help">Para que una cita reciba recordatorio, pon el móvil del paciente en el título o en la descripción del evento (por ejemplo "Ana García 612 345 678").</p>
${config.dashboardPassword ? `<form method="post" action="/salir" class="logout"><input type="hidden" name="csrf" value="${csrf}"><button class="btn small">Cerrar sesión en este dispositivo</button></form>` : ''}
<script>${LIVE}</script>
${REGISTER_SW}
</body></html>`;
}

function when(at, tz) {
  const d = new Date(String(at).includes('T') ? at : `${String(at).replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return at;
  return d.toLocaleString('es-ES', { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="9" fill="#1f8a5b"/><path d="M9 16.5l4.5 4.5L23 11.5" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// Actualiza el panel solo cuando un paciente responde, sin recargar ni repetir animaciones.
const LIVE = `(() => {
  const menus = () => document.querySelectorAll('details.more[open]');
  document.addEventListener('click', (e) => { menus().forEach((d) => { if (!d.contains(e.target)) d.open = false; }); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') menus().forEach((d) => { d.open = false; }); });
  // Con el menú abierto, el resto se atenúa para que destaque (staging).
  document.addEventListener('toggle', () => document.body.classList.toggle('staged', menus().length > 0), true);

  // Al pulsar un botón que va al servidor, se ve al momento que está trabajando.
  document.addEventListener('submit', (e) => {
    const b = e.target.querySelector('button');
    if (!b || b.disabled) return;
    b.dataset.label = b.textContent; b.textContent = b.dataset.busy || 'Un momento…';
    b.classList.add('busy'); b.setAttribute('aria-busy', 'true');
    setTimeout(() => { b.disabled = true; });
  });

  async function refresh() {
    const r = await fetch(location.pathname, { headers: { 'x-live': '1' } });
    if (!r.ok) return false;
    const next = new DOMParser().parseFromString(await r.text(), 'text/html');
    let changed = false;
    for (const sel of ['main', '.stats']) {
      const a = document.querySelector(sel), b = next.querySelector(sel);
      if (!a || !b || a.innerHTML === b.innerHTML) continue;
      changed = true;
      const before = new Map([...a.querySelectorAll('.row')].map((el) => [el.id, el.querySelector('.badge')?.textContent]));
      document.body.classList.add('live');
      a.replaceWith(b);
      b.querySelectorAll('.row').forEach((el) => {
        if (before.has(el.id) && before.get(el.id) !== el.querySelector('.badge')?.textContent) el.classList.add('pulse');
      });
    }
    return changed;
  }
  const busy = () => document.hidden || document.activeElement?.matches('input,button') || document.querySelector('details[open]');
  setInterval(() => { if (!busy()) refresh().catch(() => {}); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh().catch(() => {}); });

  // Tirar hacia abajo para actualizar, con resistencia tipo goma (ley de Jakob).
  const ptr = document.querySelector('.ptr');
  let y0 = null, pull = 0;
  const rubber = (x) => 80 * (1 - 1 / (x / 160 + 1));
  addEventListener('touchstart', (e) => { y0 = scrollY <= 0 && !menus().length ? e.touches[0].clientY : null; }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (y0 === null) return;
    const d = e.touches[0].clientY - y0;
    if (d <= 0) { pull = 0; ptr.style.transform = ''; return; }
    pull = rubber(d);
    ptr.style.transition = 'none';
    ptr.style.transform = 'translateY(' + (pull * 1.2) + 'px)';
    ptr.classList.toggle('armed', pull > 48);
  }, { passive: true });
  addEventListener('touchend', async () => {
    if (y0 === null) return;
    y0 = null;
    ptr.style.transition = '';
    if (pull > 48) {
      ptr.classList.add('spin'); ptr.style.transform = 'translateY(60px)';
      const t = Date.now();
      try { await refresh(); } catch {}
      await new Promise((r) => setTimeout(r, Math.max(0, 400 - (Date.now() - t))));
      ptr.classList.remove('spin');
    }
    pull = 0; ptr.classList.remove('armed'); ptr.style.transform = '';
  });
})();`;

function stat(label, n, tone) {
  return `<div class="stat ${tone}"><span class="n">${n || 0}</span><span>${label}</span></div>`;
}

// Una línea que dice qué ha pasado o qué va a pasar con la cita.
function nextStep(a, tz, config, now) {
  if (a.status === 'pending') {
    const at = new Date(Date.parse(a.start_at) - config.reminderHoursBefore * 3600_000);
    return at <= now ? 'El recordatorio sale en la próxima revisión' : `El recordatorio sale ${relativeWhen(at.toISOString(), tz, now)}`;
  }
  if (a.status === 'sent' && a.reminder_sent_at) return `Recordatorio enviado ${relativeWhen(sqliteUtc(a.reminder_sent_at), tz, now)}`;
  if ((a.status === 'confirmed' || a.status === 'cancelled') && a.responded_at) return `Respondió ${relativeWhen(sqliteUtc(a.responded_at), tz, now)}`;
  return '';
}

function row(a, tz, csrf, i, highlight, config, now = new Date()) {
  const { time } = formatDateParts(a.start_at, tz);
  const past = Date.parse(a.start_at) < now.getTime();
  const step = nextStep(a, tz, config, now);
  const s = STATUS[a.status] || { label: a.status, tone: 'neutral' };
  const canSend = a.phone && ['pending', 'failed', 'sent'].includes(a.status);
  const sendLabel = a.status === 'pending' ? 'Enviar recordatorio ya' : 'Reenviar recordatorio';
  const busy = { send: 'Enviando…', confirm: 'Guardando…', cancel: 'Guardando…' };
  const form = (action, label, cls = '') => `<form method="post" action="/appointments/${a.id}/${action}">
      <input type="hidden" name="csrf" value="${csrf}"><button class="btn small ${cls}" data-busy="${busy[action]}">${label}</button></form>`;
  return `<li class="row${highlight ? ' pulse' : ''}${past ? ' past' : ''}" style="--i:${Math.min(i, 8)}" id="a${a.id}">
    <span class="time">${esc(time)}</span>
    <span class="who"><strong>${esc(a.patient_name || 'Sin nombre')}</strong><small>${esc(maskPhone(a.phone))}${step ? ` · ${esc(step)}` : ''}</small>
      ${a.last_error && a.status === 'failed' ? `<small class="err">${esc(a.last_error)}</small>` : ''}</span>
    <span class="badge ${s.tone}">${s.label}</span>
    <span class="row-actions">
      ${canSend ? form('send', sendLabel) : ''}
      ${a.phone ? `<details class="more">
        <summary class="btn small ghost">Cambiar estado</summary>
        <span class="menu">
          <span class="menu-title">${esc(a.patient_name || 'Sin nombre')} · ${esc(time)}</span>
          ${a.status !== 'confirmed' ? form('confirm', 'Marcar confirmada') : ''}
          ${a.status !== 'cancelled' ? form('cancel', 'Marcar cancelada', 'danger') : ''}
        </span>
      </details>` : ''}
    </span>
  </li>`;
}

const CSS = `
:root{
  --bg:#f6f7fb; --card:#fff; --ink:#1c2233; --ink-2:#5b6478; --line:#e3e6ef;
  --brand:#1f8a5b; --brand-ink:#0e4f33; --brand-bg:#e6f4ec;
  --warn:#9a6a00; --warn-bg:#fdf3dc; --bad:#b3261e; --bad-bg:#fbe9e7; --muted:#7a8296; --muted-bg:#eef0f5;
  --ease:cubic-bezier(.22,.75,.2,1);
  --shadow:0 1px 1px rgba(28,34,51,.04),0 2px 4px rgba(28,34,51,.04),0 6px 12px rgba(28,34,51,.04);
}
@media (prefers-color-scheme:dark){:root{
  --bg:#12151d; --card:#1a1e29; --ink:#e7eaf2; --ink-2:#9aa3b8; --line:#2a3040;
  --brand:#4fb386; --brand-ink:#bfe8d3; --brand-bg:#1c3328; --warn:#e0b85c; --warn-bg:#352c17;
  --bad:#e38178; --bad-bg:#3a201e; --muted:#8c94a8; --muted-bg:#232837;}}
*{box-sizing:border-box}
body{margin:0 auto;max-width:960px;padding:calc(24px + env(safe-area-inset-top)) calc(20px + env(safe-area-inset-right)) calc(64px + env(safe-area-inset-bottom)) calc(20px + env(safe-area-inset-left));-webkit-tap-highlight-color:transparent;overscroll-behavior-y:contain;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--ink)}
h2::first-letter{text-transform:uppercase}
h1{font-size:28px;line-height:1.1;margin:0 0 4px}
h2{font-size:15px;line-height:1.15;color:var(--ink-2);margin:28px 0 8px;font-weight:600}
.top{display:flex;gap:16px;justify-content:space-between;align-items:flex-start;flex-wrap:wrap}
.brand{margin:0 0 6px;font-size:14px;font-weight:600;letter-spacing:.02em;color:var(--brand-ink);display:flex;align-items:center;gap:8px}
.mark svg{display:block;width:22px;height:22px}
.sub{margin:0;color:var(--ink-2);font-size:14px}.dry{color:var(--warn)}
.actions{display:flex;gap:8px;flex-wrap:wrap}
form{display:inline;margin:0}
.btn{display:inline-flex;align-items:center;min-height:44px;padding:0 18px;border-radius:10px;border:1px solid var(--line);
  background:var(--card);color:var(--ink);font:inherit;font-size:15px;text-decoration:none;cursor:pointer;
  box-shadow:var(--shadow);transition:transform .15s var(--ease),background .15s var(--ease)}
.btn:hover{background:var(--muted-bg)}.btn:active{transform:scale(.96) translateY(1px);box-shadow:inset 0 1px 2px rgba(0,0,0,.08)}
.btn.primary{background:var(--brand);border-color:var(--brand);color:#fff}
.btn.small{min-height:44px;padding:0 14px;font-size:14px}
.btn.danger{color:var(--bad)}
.flash{margin:16px 0;padding:12px 16px;border-radius:10px;background:var(--brand-bg);color:var(--brand-ink);
  animation:wipe .3s var(--ease) both}
.flash.error{background:var(--bad-bg);color:var(--bad);animation:wipe .3s var(--ease) both,shake .38s var(--ease) .3s}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:20px 0 4px}
.stat{background:var(--card);border-radius:12px;padding:12px 16px;box-shadow:var(--shadow);display:flex;flex-direction:column;font-size:13px;color:var(--ink-2)}
.stat .n{font-size:26px;line-height:1.1;font-variant-numeric:tabular-nums;color:var(--ink);font-weight:600}
.stat.ok .n{color:var(--brand)}.stat.warn .n{color:var(--warn)}.stat.bad .n{color:var(--bad)}
.list{list-style:none;margin:0;padding:0;background:var(--card);border-radius:14px;box-shadow:var(--shadow)}
.row:first-child{border-radius:14px 14px 0 0}.row:last-child{border-radius:0 0 14px 14px}.row:only-child{border-radius:14px}
.row{position:relative}.row:has(.more[open]){z-index:3}
.row{display:grid;grid-template-columns:64px 1fr auto;gap:4px 16px;align-items:center;padding:12px 20px;border-top:1px solid var(--line);
  animation:in .25s var(--ease) both;animation-delay:calc(var(--i) * 50ms)}
.row:first-child{border-top:0}
.time{font-variant-numeric:tabular-nums;font-weight:600;font-size:17px}
.who{display:flex;flex-direction:column;min-width:0}.who small{color:var(--ink-2);font-size:13px}.who .err{color:var(--bad)}
.badge{font-size:13px;padding:4px 10px;border-radius:999px;white-space:nowrap;justify-self:end}
.badge.ok{background:var(--brand-bg);color:var(--brand-ink)}.badge.warn{background:var(--warn-bg);color:var(--warn)}
.badge.bad{background:var(--bad-bg);color:var(--bad)}.badge.muted,.badge.neutral{background:var(--muted-bg);color:var(--muted)}
.row-actions{grid-column:2 / -1;display:flex;gap:8px;flex-wrap:wrap}
.more{position:relative;margin-left:auto}
.more summary{list-style:none;color:var(--ink-2);box-shadow:none;border-color:transparent;background:transparent}
.more summary::-webkit-details-marker{display:none}
.more summary::after{content:"";width:7px;height:7px;margin-left:8px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:translateY(-2px) rotate(45deg);transition:transform .15s var(--ease)}
.more[open] summary::after{transform:translateY(2px) rotate(-135deg)}
.more .menu{position:absolute;right:0;top:calc(100% + 6px);z-index:2;display:flex;flex-direction:column;gap:6px;padding:8px;background:var(--card);
  border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow),0 12px 24px rgba(28,34,51,.08);min-width:200px;
  transform-origin:top right;animation:popin .2s var(--ease)}
.more .menu .btn{width:100%;box-shadow:none}
.menu-title{display:none}
.row.pulse{animation:in .25s var(--ease) both,glow .9s var(--ease) .1s}
.row.pulse .badge{animation:pop .32s var(--ease) .1s}
.row.past{opacity:.6}
.empty{background:var(--card);border-radius:14px;padding:32px;box-shadow:var(--shadow);margin-top:24px}
.empty p{margin:0 0 16px;color:var(--ink-2)}
.log{margin-top:32px;color:var(--ink-2);font-size:13px}.log summary{cursor:pointer;min-height:44px;display:flex;align-items:center}
.log ul{padding-left:18px}.log time{font-variant-numeric:tabular-nums}
.others{margin-top:28px;color:var(--ink-2);font-size:14px}.others summary{cursor:pointer;min-height:44px;display:flex;align-items:center}
.others ul{margin:0;padding:12px 20px;list-style:none;background:var(--card);border-radius:14px;box-shadow:var(--shadow)}
.others li{padding:6px 0}.others li span{font-variant-numeric:tabular-nums;color:var(--ink);margin-right:8px}
.log .err{color:var(--bad)}
.register{display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-top:10px}
.register label{display:flex;flex-direction:column;gap:4px;font-size:14px}
input{font:inherit;min-height:44px;padding:0 12px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--ink);transition:border-color .15s var(--ease)}
input:focus{outline:2px solid var(--brand);outline-offset:1px}
input:user-invalid{border-color:var(--bad);animation:shake .38s var(--ease)}
.live .row{animation:none}.live .row.pulse{animation:glow .9s var(--ease)}
.help{color:var(--ink-2);font-size:14px;margin-top:24px}
.btn.busy{color:var(--ink-2);cursor:progress}.btn.primary.busy{color:#fff;opacity:.85}
.btn.busy::before{content:"";width:14px;height:14px;margin-right:8px;border-radius:50%;border:2px solid currentColor;border-right-color:transparent;animation:spin .7s linear infinite}
.row,.stats,header,.others,.log,.help{transition:opacity .2s var(--ease),filter .2s var(--ease)}
.staged .row:not(:has(.more[open])),.staged .stats,.staged header,.staged h2,.staged .others,.staged .log,.staged .help{opacity:.45;filter:blur(1px)}
.ptr{position:fixed;left:50%;top:calc(-48px + env(safe-area-inset-top));z-index:5;width:36px;height:36px;margin-left:-18px;border-radius:50%;
  background:var(--card);box-shadow:var(--shadow);display:grid;place-items:center;transition:transform .25s var(--ease)}
.ptr span{width:16px;height:16px;border-radius:50%;border:2px solid var(--muted);border-right-color:transparent;transition:border-color .15s var(--ease),transform .15s var(--ease)}
.ptr.armed span{border-color:var(--brand);border-right-color:transparent;transform:rotate(180deg)}
.ptr.spin span{border-color:var(--brand);border-right-color:transparent;animation:spin .7s linear infinite}
@media (max-width:600px){
  .more{position:static}
  .row:has(.more[open]){animation:none;transform:none}
  .more .menu{position:fixed;left:0;right:0;bottom:0;top:auto;z-index:20;min-width:0;padding:12px 16px calc(16px + env(safe-area-inset-bottom));
    border-radius:18px 18px 0 0;border-width:1px 0 0;gap:8px;animation:sheet .25s var(--ease)}
  .more .menu .btn{min-height:52px;font-size:16px;justify-content:center}
  .menu-title{display:block;text-align:center;font-size:14px;font-weight:600;color:var(--ink-2);padding:4px 0 6px}
  .more[open] > summary::before{content:"";position:fixed;inset:0;z-index:19;background:rgba(18,21,29,.32);animation:fade .2s var(--ease)}
  .staged .row:not(:has(.more[open])),.staged .stats,.staged header,.staged h2,.staged .others,.staged .log,.staged .help{filter:none;opacity:1}
}
.logout{display:block;margin-top:16px}
@media (max-width:600px){.stats{grid-template-columns:repeat(2,1fr)}.row{grid-template-columns:52px 1fr}.badge{grid-column:2;justify-self:start}}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes sheet{from{transform:translateY(28px);opacity:0}to{transform:none;opacity:1}}
@keyframes fade{from{opacity:0}}
@keyframes popin{from{opacity:0;transform:scale(.95)}to{opacity:1;transform:none}}
@keyframes in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes wipe{from{clip-path:inset(0 0 100% 0)}to{clip-path:inset(0)}}
@keyframes pop{0%,100%{transform:none}50%{transform:scale(1.045)}}
@keyframes glow{0%{background:var(--brand-bg)}100%{background:transparent}}
@keyframes shake{0%,100%{transform:none}20%{transform:translateX(-6px)}40%{transform:translateX(6px)}60%{transform:translateX(-4px)}80%{transform:translateX(4px)}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`;
