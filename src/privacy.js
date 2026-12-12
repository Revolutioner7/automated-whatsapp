// Política de privacidad pública (la exige Meta para publicar la app).
// El responsable y el correo de contacto vienen de PRIVACY_OWNER y PRIVACY_EMAIL.
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function renderPrivacy(config) {
  const owner = esc(config.privacy.owner || 'el titular del servicio');
  const email = config.privacy.email ? `<a href="mailto:${esc(config.privacy.email)}">${esc(config.privacy.email)}</a>` : 'el correo de contacto del titular';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Política de privacidad · Recordatorio Citas</title>
<style>body{font:16px/1.6 system-ui,sans-serif;max-width:720px;margin:40px auto;padding:0 20px;color:#1f2328}h1{font-size:1.6rem}h2{font-size:1.1rem;margin-top:2rem}</style></head><body>
<h1>Política de privacidad</h1>
<p>Recordatorio Citas envía recordatorios de citas por WhatsApp y recoge si el paciente confirma o cancela. Esta política explica qué datos se tratan y cómo.</p>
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
