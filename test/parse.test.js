import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhone, findPhone, parseEvent, formatDateParts } from '../src/parse.js';
import { interpretReply, appointmentIdFromPayload } from '../src/whatsapp.js';

test('normaliza teléfonos españoles en formatos habituales', () => {
  for (const raw of ['612345678', '612 345 678', '612-34-56-78', '+34 612 345 678', '0034612345678', '34612345678', '(+34) 612.345.678']) {
    assert.equal(normalizePhone(findPhone(raw)?.match), '34612345678', raw);
  }
  assert.equal(normalizePhone('+44 7700 900123'), '447700900123');
  assert.equal(normalizePhone('12345'), null);
});

test('saca nombre y teléfono del título o la descripción', () => {
  const a = parseEvent({ id: '1', summary: 'Ana García 612 345 678', start: { dateTime: '2026-12-10T09:00:00+01:00' } });
  assert.equal(a.patientName, 'Ana García');
  assert.equal(a.phone, '34612345678');
  const b = parseEvent({ id: '2', summary: '✅ Luis Pérez', description: 'Primera sesión<br>Tel: +34 699 111 222', start: { dateTime: '2026-12-10T10:00:00+01:00' } });
  assert.equal(b.patientName, 'Luis Pérez');
  assert.equal(b.phone, '34699111222');
  const c = parseEvent({ id: '3', summary: 'Reunión equipo', start: { dateTime: '2026-12-10T10:00:00+01:00' } });
  assert.equal(c.phone, null);
});

test('formatea fecha y hora en horario de Madrid', () => {
  const { date, time } = formatDateParts('2026-12-10T08:00:00Z', 'Europe/Madrid');
  assert.equal(time, '09:00');
  assert.match(date, /jueves, 10 de diciembre/);
});

test('interpreta respuestas de botón y de texto', () => {
  assert.equal(interpretReply({ payload: 'CONFIRM:5' }), 'confirm');
  assert.equal(interpretReply({ payload: 'CANCEL:5' }), 'cancel');
  assert.equal(interpretReply({ payload: 'Confirmo', text: 'Confirmo' }), 'confirm');
  assert.equal(interpretReply({ text: 'Sí, allí estaré' }), 'confirm');
  assert.equal(interpretReply({ text: 'Lo siento, no puedo ir' }), 'cancel');
  assert.equal(interpretReply({ text: '¿A qué hora era?' }), null);
  assert.equal(appointmentIdFromPayload('CONFIRM:42'), 42);
  assert.equal(appointmentIdFromPayload('Confirmo'), null);
});
