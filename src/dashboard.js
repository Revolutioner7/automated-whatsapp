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

function maskPhone(p) {
  if (!p) return '—';
  return `+${p.slice(0, p.length - 9)} ${p.slice(-9, -6)} ••• ${p.slice(-3)}`;
}

export function renderDashboard({ appointments, config, googleConnected, lastTick, log, csrf, flash, highlightId, whatsappRegistered = false }) {
  const tz = config.timezone;
  const counts = appointments.reduce((a, x) => ((a[x.status] = (a[x.status] || 0) + 1), a), {});
  const byDay = new Map();
  for (const a of appointments) {
    const { date } = formatDateParts(a.start_at, tz);
    if (!byDay.has(date)) byDay.set(date, []);
    byDay.get(date).push(a);
  }
  let rowIndex = 0;
  const days = [...byDay].map(([day, items]) => `
    <section class="day">
      <h2>${esc(day)}</h2>
      <ul class="list">
        ${items.map((a) => row(a, tz, csrf, rowIndex++, a.id === highlightId, config)).join('')}
      </ul>
    </section>`).join('');

  const empty = `
    <div class="empty">
      <p>No hay citas en los próximos ${config.syncDaysAhead} días.</p>
      ${googleConnected
        ? `<form method="post" action="/sync"><input type="hidden" name="csrf" value="${csrf}"><button class="btn primary">Revisar el calendario ahora</button></form>`
        : `<a class="btn primary" href="/auth/google">Conectar Google Calendar</a>`}
    </div>`;

  return `<!doctype html>
<html lang="es"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Recuerdiko · Confirmaciones de citas</title>
${HEAD_TAGS}
<style>${CSS}</style>
</head><body>
<header class="top">
  <div>
    <p class="brand">Recuerdiko</p>
    <h1>Confirmaciones de citas</h1>
    <p class="sub">${googleConnected ? 'Google Calendar conectado' : 'Google Calendar sin conectar'}
      · recordatorio ${config.reminderHoursBefore} h antes${config.dryRun ? ' · <strong class="dry">modo prueba: no se envía nada</strong>' : ''}</p>
  </div>
  <div class="actions">
    ${googleConnected ? '' : '<a class="btn primary" href="/auth/google">Conectar Google Calendar</a>'}
    <form method="post" action="/sync"><input type="hidden" name="csrf" value="${csrf}"><button class="btn">Revisar el calendario ahora</button></form>
  </div>
</header>
${flash ? `<div class="flash ${flash.type}" role="status">${esc(flash.text)}</div>` : ''}
<div class="stats">
  ${stat('Confirmadas', counts.confirmed, 'ok')}
  ${stat('Esperando', counts.sent, 'warn')}
  ${stat('Canceladas', counts.cancelled, 'bad')}
  ${stat('Sin teléfono', counts.no_phone, 'muted')}
</div>
${!whatsappRegistered && appointments.some((a) => a.status === 'failed' && /133010/.test(a.last_error || '')) ? `
<div class="flash error" role="alert">Meta dice que el número de WhatsApp no está registrado.
  <form method="post" action="/whatsapp/register" class="register">
    <input type="hidden" name="csrf" value="${csrf}">
    <label>Elige un PIN de 6 cifras y guárdalo <input name="pin" inputmode="numeric" pattern="\\d{6}" maxlength="6" required></label>
    <button class="btn small">Registrar número</button>
  </form>
</div>` : ''}
<main>${appointments.length ? days : empty}</main>
<details class="log">
  <summary>Actividad reciente${lastTick ? ` · última revisión ${esc(new Date(lastTick.at).toLocaleString('es-ES', { timeZone: tz }))}` : ''}</summary>
  <ul>${log.map((l) => `<li><time>${esc(l.at)}</time> ${esc(l.kind)}${l.appointment_id ? ` #${l.appointment_id}` : ''}${l.detail ? ` · ${esc(l.detail)}` : ''}</li>`).join('') || '<li>Sin actividad todavía.</li>'}</ul>
</details>
<p class="help">Para que una cita reciba recordatorio, pon el móvil del paciente en el título o en la descripción del evento (por ejemplo "Ana García 612 345 678").</p>
${config.dashboardPassword ? `<form method="post" action="/salir" class="logout"><input type="hidden" name="csrf" value="${csrf}"><button class="btn small">Cerrar sesión en este dispositivo</button></form>` : ''}
${REGISTER_SW}
</body></html>`;
}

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
  const form = (action, label, cls = '') => `<form method="post" action="/appointments/${a.id}/${action}">
      <input type="hidden" name="csrf" value="${csrf}"><button class="btn small ${cls}">${label}</button></form>`;
  return `<li class="row${highlight ? ' pulse' : ''}${past ? ' past' : ''}" style="--i:${Math.min(i, 8)}" id="a${a.id}">
    <span class="time">${esc(time)}</span>
    <span class="who"><strong>${esc(a.patient_name || 'Sin nombre')}</strong><small>${esc(maskPhone(a.phone))}${step ? ` · ${esc(step)}` : ''}</small>
      ${a.last_error && a.status === 'failed' ? `<small class="err">${esc(a.last_error)}</small>` : ''}</span>
    <span class="badge ${s.tone}">${s.label}</span>
    <span class="row-actions">
      ${canSend ? form('send', sendLabel) : ''}
      ${a.status !== 'confirmed' && a.phone ? form('confirm', 'Marcar confirmada') : ''}
      ${a.status !== 'cancelled' && a.phone ? form('cancel', 'Marcar cancelada', 'danger') : ''}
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
body{margin:0 auto;max-width:960px;padding:24px 20px 64px;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--ink)}
h2::first-letter{text-transform:uppercase}
h1{font-size:28px;line-height:1.1;margin:0 0 4px}
h2{font-size:15px;line-height:1.15;color:var(--ink-2);margin:28px 0 8px;font-weight:600}
.top{display:flex;gap:16px;justify-content:space-between;align-items:flex-start;flex-wrap:wrap}
.brand{margin:0 0 6px;font-size:13px;font-weight:600;letter-spacing:.04em;color:var(--ink-2)}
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
.list{list-style:none;margin:0;padding:0;background:var(--card);border-radius:14px;box-shadow:var(--shadow);overflow:hidden}
.row{display:grid;grid-template-columns:64px 1fr auto;gap:4px 16px;align-items:center;padding:12px 20px;border-top:1px solid var(--line);
  animation:in .25s var(--ease) both;animation-delay:calc(var(--i) * 50ms)}
.row:first-child{border-top:0}
.time{font-variant-numeric:tabular-nums;font-weight:600;font-size:17px}
.who{display:flex;flex-direction:column;min-width:0}.who small{color:var(--ink-2);font-size:13px}.who .err{color:var(--bad)}
.badge{font-size:13px;padding:4px 10px;border-radius:999px;white-space:nowrap;justify-self:end}
.badge.ok{background:var(--brand-bg);color:var(--brand-ink)}.badge.warn{background:var(--warn-bg);color:var(--warn)}
.badge.bad{background:var(--bad-bg);color:var(--bad)}.badge.muted,.badge.neutral{background:var(--muted-bg);color:var(--muted)}
.row-actions{grid-column:2 / -1;display:flex;gap:8px;flex-wrap:wrap}
.row-actions form:last-child{margin-left:auto}
.row.pulse{animation:in .25s var(--ease) both,glow .9s var(--ease) .1s}
.row.pulse .badge{animation:pop .32s var(--ease) .1s}
.row.past{opacity:.6}
.empty{background:var(--card);border-radius:14px;padding:32px;box-shadow:var(--shadow);margin-top:24px}
.empty p{margin:0 0 16px;color:var(--ink-2)}
.log{margin-top:32px;color:var(--ink-2);font-size:13px}.log summary{cursor:pointer;min-height:44px;display:flex;align-items:center}
.log ul{padding-left:18px}.log time{font-variant-numeric:tabular-nums}
.help{color:var(--ink-2);font-size:14px;margin-top:24px}
.logout{display:block;margin-top:16px}
@media (max-width:600px){.stats{grid-template-columns:repeat(2,1fr)}.row{grid-template-columns:52px 1fr}.badge{grid-column:2;justify-self:start}}
@keyframes in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes wipe{from{clip-path:inset(0 0 100% 0)}to{clip-path:inset(0)}}
@keyframes pop{0%,100%{transform:none}50%{transform:scale(1.045)}}
@keyframes glow{0%{background:var(--brand-bg)}100%{background:transparent}}
@keyframes shake{0%,100%{transform:none}20%{transform:translateX(-6px)}40%{transform:translateX(6px)}60%{transform:translateX(-4px)}80%{transform:translateX(4px)}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`;
