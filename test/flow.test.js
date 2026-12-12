import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { loadConfig } from '../src/config.js';
import { ReminderService } from '../src/service.js';
import { FakeCalendar, FakeWhatsApp, event, buttonWebhook } from './fakes.js';

const NOW = new Date('2026-12-09T10:00:00Z');
const inHours = (h) => new Date(NOW.getTime() + h * 3600_000).toISOString();

function setup(events) {
  const config = loadConfig({ skipDotEnv: true, REMINDER_HOURS_BEFORE: '24', SYNC_DAYS_AHEAD: '7', DRY_RUN: 'false' });
  const store = openDb(':memory:');
  const calendar = new FakeCalendar(events);
  const whatsapp = new FakeWhatsApp();
  let now = NOW;
  const service = new ReminderService({ config, store, calendar, whatsapp, now: () => now });
  return { config, store, calendar, whatsapp, service, setNow: (d) => (now = d) };
}

test('flujo completo: sincroniza, envía y el paciente confirma', async () => {
  const t = setup([
    event('e1', 'Ana García 612345678', inHours(20)),   // dentro de las 24 h → se envía
    event('e2', 'Luis Pérez 699111222', inHours(48)),   // aún no toca
    event('e3', 'Comida con Marta', inHours(5)),         // sin teléfono
  ]);
  const r = await t.service.tick();
  assert.deepEqual(r.sync, { events: 3, created: 3, rescheduled: 0, removed: 0 });
  assert.deepEqual(r.send, { due: 1, sent: 1, failed: 0 });

  const msg = t.whatsapp.sent[0];
  assert.equal(msg.to, '34612345678');
  assert.equal(msg.name, 'Ana'); // solo nombre de pila
  assert.equal(t.calendar.events.get('e1').summary, '⏳ Ana García 612345678');
  assert.equal(t.store.getByEventId('e3').status, 'no_phone');

  // Un segundo tick no reenvía.
  assert.equal((await t.service.tick()).send.sent, 0);

  // El paciente pulsa "Confirmo".
  const res = await t.service.handleWebhook(buttonWebhook({ from: '34612345678', contextId: msg.id, payload: `CONFIRM:${msg.appointmentId}` }));
  assert.deepEqual(res, [{ appointmentId: msg.appointmentId, handled: true, status: 'confirmed' }]);
  assert.equal(t.store.getByEventId('e1').status, 'confirmed');
  assert.equal(t.calendar.events.get('e1').summary, '✅ Ana García 612345678');
  assert.equal(t.calendar.events.get('e1').colorId, '10');
  assert.match(t.whatsapp.sent.at(-1).text, /Te esperamos/);

  // Al resincronizar, la marca ✅ no cambia el nombre ni el estado.
  await t.service.tick();
  const appt = t.store.getByEventId('e1');
  assert.equal(appt.status, 'confirmed');
  assert.equal(appt.patient_name, 'Ana García');
});

test('cancelación por botón cuyo payload es solo el texto (sin id)', async () => {
  const t = setup([event('e1', 'Ana 612345678', inHours(10))]);
  await t.service.tick();
  const msg = t.whatsapp.sent[0];
  await t.service.handleWebhook(buttonWebhook({ from: '34612345678', contextId: msg.id, payload: 'Cancelo', text: 'Cancelo' }));
  assert.equal(t.store.getByEventId('e1').status, 'cancelled');
  assert.equal(t.calendar.events.get('e1').colorId, '11');
});

test('un número distinto no puede cambiar una cita ajena', async () => {
  const t = setup([event('e1', 'Ana 612345678', inHours(10))]);
  await t.service.tick();
  const msg = t.whatsapp.sent[0];
  const res = await t.service.handleWebhook(buttonWebhook({ from: '34600000000', contextId: msg.id, payload: `CANCEL:${msg.appointmentId}` }));
  assert.equal(res[0].handled, false);
  assert.equal(t.store.getByEventId('e1').status, 'sent');
});

test('si la cita se mueve, vuelve a preguntar', async () => {
  const t = setup([event('e1', 'Ana 612345678', inHours(10))]);
  await t.service.tick();
  await t.service.handleWebhook(buttonWebhook({ from: '34612345678', contextId: 'wamid.1', payload: 'CONFIRM:1' }));
  // La terapeuta mueve la cita 2 horas más tarde.
  const ev = t.calendar.events.get('e1');
  ev.start.dateTime = inHours(12);
  const r = await t.service.tick();
  assert.equal(r.sync.rescheduled, 1);
  assert.equal(r.send.sent, 1);
  assert.equal(t.store.getByEventId('e1').status, 'sent');
});

test('evento borrado del calendario y errores de envío', async () => {
  const t = setup([event('e1', 'Ana 612345678', inHours(30)), event('e2', 'Luis 699111222', inHours(10))]);
  t.whatsapp.fail = 'WhatsApp 400 (131026): número no válido';
  await t.service.tick();
  assert.equal(t.store.getByEventId('e2').status, 'failed');
  assert.match(t.store.getByEventId('e2').last_error, /131026/);
  t.calendar.events.delete('e1');
  const r = await t.service.tick();
  assert.equal(r.sync.removed, 1);
  assert.equal(t.store.getByEventId('e1').status, 'removed');
});

test('RGPD: borra las citas pasadas tras el periodo de retención', async () => {
  const t = setup([event('e1', 'Ana 612345678', inHours(10))]);
  await t.service.tick();
  t.setNow(new Date(NOW.getTime() + 40 * 24 * 3600_000));
  t.calendar.events.clear();
  const r = await t.service.tick();
  assert.equal(r.purged, 1);
  assert.equal(t.store.getByEventId('e1'), undefined);
});

test('al cancelar se avisa a la terapeuta en su calendario y el aviso no se cuenta como cita', async () => {
  const t = setup([event('e1', 'Ana 612345678', inHours(10))]);
  t.config.business = { name: 'Consulta Marta', phone: '600 111 222' };
  await t.service.tick();
  const msg = t.whatsapp.sent[0];
  await t.service.handleWebhook(buttonWebhook({ from: '34612345678', contextId: msg.id, payload: `CANCEL:${msg.appointmentId}`, text: 'Cancelo' }));
  assert.equal(t.calendar.inserted.length, 1);
  assert.match(t.calendar.inserted[0].summary, /Ana ha cancelado/);
  assert.equal(t.calendar.inserted[0].reminders.overrides[0].minutes, 0);
  const ack = t.whatsapp.sent.find((m) => m.kind === 'text');
  assert.match(ack.text, /Gracias por avisar, Ana/);
  assert.match(ack.text, /600 111 222/);
  // La siguiente sincronización ignora el aviso aunque caiga dentro del rango.
  const r = await t.service.syncCalendar();
  assert.equal(r.events, 1);
});

test('un mensaje que no se entiende también avisa a la terapeuta', async () => {
  const t = setup([event('e1', 'Ana 612345678', inHours(10))]);
  await t.service.tick();
  const msg = t.whatsapp.sent[0];
  await t.service.handleWebhook(buttonWebhook({ from: '34612345678', contextId: msg.id, payload: null, text: '¿Puedo llevar a mi hija?' }));
  assert.equal(t.store.getByEventId('e1').status, 'sent');
  assert.match(t.calendar.inserted[0].summary, /Ana te ha escrito/);
  assert.match(t.calendar.inserted[0].description, /llevar a mi hija/);
});

test('plantilla v2 manda el nombre de la consulta como segundo parámetro', async () => {
  const { WhatsApp } = await import('../src/whatsapp.js');
  let body;
  const wa = new WhatsApp(loadConfig({ skipDotEnv: true, DRY_RUN: 'false', WHATSAPP_TEMPLATE_BUSINESS: 'true' }),
    async (_u, o) => { body = JSON.parse(o.body); return { ok: true, json: async () => ({ messages: [{ id: 'x' }] }) }; });
  await wa.sendReminder({ to: '34', name: 'Ana', business: 'Consulta Marta', date: 'lunes', time: '11:00', appointmentId: 1 });
  assert.deepEqual(body.template.components[0].parameters.map((p) => p.text), ['Ana', 'Consulta Marta', 'lunes', '11:00']);
});
