// Extrae el teléfono y el nombre del paciente de un evento de calendario.
// Convención para la terapeuta: poner el móvil en el título o en la descripción,
// p. ej. "Ana García 612 345 678" o en la descripción "Tel: +34 612345678".

const PHONE_RE = /(?:\+|00)?\d[\d\s.\-()]{7,16}\d/g;

export function normalizePhone(raw, defaultCountryCode = '34') {
  if (!raw) return null;
  let s = String(raw).trim();
  const intl = s.startsWith('+') || s.startsWith('00');
  let digits = s.replace(/\D/g, '');
  if (s.startsWith('00')) digits = digits.slice(2);
  if (!intl) {
    // Número nacional español: 9 dígitos que empiezan por 6, 7, 8 o 9.
    if (digits.length === 9) digits = defaultCountryCode + digits;
    else if (!(digits.startsWith(defaultCountryCode) && digits.length === defaultCountryCode.length + 9)) return null;
  }
  if (digits.length < 10 || digits.length > 15) return null;
  return digits; // formato que usa WhatsApp: sin "+"
}

export function findPhone(text, defaultCountryCode = '34') {
  if (!text) return null;
  for (const m of String(text).matchAll(PHONE_RE)) {
    const p = normalizePhone(m[0], defaultCountryCode);
    if (p) return { phone: p, match: m[0] };
  }
  return null;
}

export function parseEvent(ev, defaultCountryCode = '34') {
  const summary = (ev.summary || '').trim();
  const description = stripHtml(ev.description || '');
  const inTitle = findPhone(summary, defaultCountryCode);
  const found = inTitle || findPhone(description, defaultCountryCode);
  let name = summary;
  if (inTitle) name = summary.replace(inTitle.match, '');
  // Quita marcas de estado que añadimos nosotros y separadores sueltos.
  name = name.replace(/^\s*(✅|❌|⏳)\s*/u, '').replace(/[-–|·:,\s]+$/u, '').replace(/^[-–|·:,\s]+/u, '').trim();
  return {
    eventId: ev.id,
    patientName: name || null,
    phone: found ? found.phone : null,
    startAt: toIso(ev.start),
    endAt: ev.end ? toIso(ev.end) : null,
  };
}

// Solo nos interesan citas con hora (no eventos de día completo).
export function isTimedEvent(ev) {
  return ev && ev.status !== 'cancelled' && ev.start && ev.start.dateTime;
}

function toIso(t) {
  return new Date(t.dateTime || t.date).toISOString();
}

function stripHtml(s) {
  return s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ');
}

export function firstName(name) {
  if (!name) return '';
  return name.trim().split(/\s+/)[0];
}

// "hoy a las 17:21", "mañana a las 11:00", "el lunes 14 a las 11:00" (para el panel).
export function relativeWhen(iso, timezone = 'Europe/Madrid', now = new Date()) {
  const d = new Date(iso);
  const day = (x) => new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(x);
  const time = new Intl.DateTimeFormat('es-ES', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  const diff = Math.round((Date.parse(day(d)) - Date.parse(day(now))) / 86_400_000);
  if (diff === 0) return `hoy a las ${time}`;
  if (diff === 1) return `mañana a las ${time}`;
  if (diff === -1) return `ayer a las ${time}`;
  const wd = new Intl.DateTimeFormat('es-ES', { timeZone: timezone, weekday: 'long', day: 'numeric' }).format(d);
  return `el ${wd} a las ${time}`;
}

// SQLite guarda datetime('now') en UTC sin zona: "2026-12-12 16:22:35".
export function sqliteUtc(s) {
  return s ? `${String(s).replace(' ', 'T')}${/Z|[+-]\d\d:?\d\d$/.test(s) ? '' : 'Z'}` : null;
}

export function formatDateParts(iso, timezone = 'Europe/Madrid') {
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat('es-ES', { timeZone: timezone, weekday: 'long', day: 'numeric', month: 'long' }).format(d);
  const time = new Intl.DateTimeFormat('es-ES', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  return { date, time };
}
