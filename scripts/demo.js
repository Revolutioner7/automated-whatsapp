// Demo sin cuentas: calendario y WhatsApp simulados, datos inventados.
// Ejecuta `npm run demo` y abre http://localhost:3000
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';
import { ReminderService } from '../src/service.js';
import { startServer } from '../src/app.js';
import { FakeCalendar, FakeWhatsApp, event, buttonWebhook } from '../test/fakes.js';

const config = loadConfig({ skipDotEnv: true, DASHBOARD_PASSWORD: process.env.DASHBOARD_PASSWORD || '', PORT: process.env.PORT || '3000', REMINDER_HOURS_BEFORE: '24' });
const store = openDb(':memory:');
// Horas relativas a ahora, redondeadas a la media hora.
const at = (hours) => {
  const d = new Date(Date.now() + hours * 3600_000);
  d.setMinutes(d.getMinutes() < 30 ? 0 : 30, 0, 0);
  return d.toISOString();
};
const calendar = new FakeCalendar([
  event('d1', 'Ana García 612 345 678', at(3)),
  event('d2', 'Luis Pérez', at(5), 'Tel: +34 699 111 222'),
  event('d3', 'Marta Ruiz 655 000 111', at(7)),
  event('d4', 'Supervisión clínica', at(9)),
  event('d5', 'Jorge Sanz 644 222 333', at(21)),
  event('d6', 'Elena Mora 633 444 555', at(50)),
  event('d7', 'Pablo Gil 622 555 666', at(52)),
]);
const whatsapp = new FakeWhatsApp();
const service = new ReminderService({ config, store, calendar, whatsapp });

await service.tick();
// Simulamos que dos pacientes responden.
const sentTo = (phone) => whatsapp.sent.find((m) => m.to === phone);
for (const [phone, action] of [['34612345678', 'CONFIRM'], ['34655000111', 'CANCEL']]) {
  const m = sentTo(phone);
  if (m) await service.handleWebhook(buttonWebhook({ from: phone, contextId: m.id, payload: `${action}:${m.appointmentId}` }));
}
startServer({ config, store, calendar, service });
console.log(`Demo en http://localhost:${config.port}`);
