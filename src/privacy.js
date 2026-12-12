// Política de privacidad pública (la exige Meta para publicar la app).
// El responsable y el correo de contacto vienen de PRIVACY_OWNER y PRIVACY_EMAIL.
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function renderPrivacy(config) {
  const owner = esc(config.privacy.owner || 'el titular del servicio');
  const email = config.privacy.email ? `<a href="mailto:${esc(config.privacy.email)}">${esc(config.privacy.email)}</a>` : 'el correo de contacto del titular';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Política de privacidad · Recuerdiko</title>
<style>
:root{--bg:#f6f7fb;--ink:#1c2233;--ink-2:#5b6478;--brand:#1f8a5b;--brand-ink:#0e4f33}
@media (prefers-color-scheme:dark){:root{--bg:#12151d;--ink:#e7eaf2;--ink-2:#9aa3b8;--brand:#4fb386;--brand-ink:#bfe8d3}}
body{font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;max-width:680px;margin:0 auto;padding:40px 20px 64px;background:var(--bg);color:var(--ink)}
.brand{margin:0 0 24px;font-size:14px;font-weight:600;color:var(--brand-ink);display:flex;align-items:center;gap:8px}
.brand svg{width:22px;height:22px}
h1{font-size:28px;line-height:1.1;margin:0 0 16px}h2{font-size:18px;line-height:1.15;margin:36px 0 8px}
p,li{color:var(--ink)}a{color:var(--brand)}
</style></head><body>
<p class="brand"><svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#1f8a5b"/><path d="M9 16.5l4.5 4.5L23 11.5" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>Recuerdiko</p>
<h1>Política de privacidad</h1>
<p>Recuerdiko envía recordatorios de citas por WhatsApp y recoge si el paciente confirma o cancela. Esta política explica qué datos se tratan y cómo.</p>
<h2>Responsable y encargado</h2>
<p>El profesional que usa el servicio es el responsable de los datos de sus pacientes. ${owner} presta el servicio como encargado del tratamiento. Contacto: ${email}.</p>
<h2>Datos que tratamos</h2>
<ul><li>Nombre de pila y número de móvil del paciente, tomados del calendario del profesional.</li>
<li>Fecha y hora de la cita, y la respuesta (confirma o cancela).</li></ul>
<p>No tratamos el motivo de la cita ni datos de salud. Los mensajes solo contienen nombre, fecha y hora.</p>
<h2>Finalidad y base legal</h2>
<p>Recordar la cita y gestionar su confirmación, como parte de la relación entre el paciente y el profesional (ejecución de un contrato e interés legítimo).</p>
<h2>Proveedores</h2>
<ul><li>Meta Platforms (WhatsApp Business), para enviar y recibir los mensajes.</li>
<li>Google (Google Calendar), para leer y marcar las citas del profesional. Solo se pide acceso a los eventos del calendario.</li>
<li>Railway, que aloja el servicio en un centro de datos de la Unión Europea (Ámsterdam).</li></ul>
<h2>Conservación</h2>
<p>Las citas se borran automáticamente ${Number(config.retentionDays) || 30} días después de su fecha.</p>
<h2>Tus derechos y eliminación de datos</h2>
<p>Puedes pedir acceso, rectificación, supresión u oposición escribiendo a ${email} o directamente a tu profesional. Para dejar de recibir recordatorios basta con decírselo. Borraremos tus datos en un plazo máximo de 30 días. También puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).</p>
</body></html>`;
}
