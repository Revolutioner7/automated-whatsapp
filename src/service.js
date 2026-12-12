import { parseEvent, isTimedEvent, firstName, formatDateParts } from './parse.js';
import { markedSummary, CALENDAR_MARKS, ALERT_PROP, isAlertEvent } from './google.js';
import { parseWebhook, interpretReply, appointmentIdFromPayload } from './whatsapp.js';

const H = 3600_000;

export class ReminderService {
  constructor({ config, store, calendar, whatsapp, now = () => new Date() }) {
    Object.assign(this, { config, store, calendar, whatsapp, now });
    this.running = false;
  }

  // 1) Trae las citas del calendario a la base de datos.
  async syncCalendar() {
    if (!this.calendar.isConnected()) return { skipped: 'google_not_connected' };
    const from = this.now();
    const to = new Date(from.getTime() + this.config.syncDaysAhead * 24 * H);
    const events = (await this.calendar.listEvents(from.toISOString(), to.toISOString())).filter((ev) => isTimedEvent(ev) && !isAlertEvent(ev));
    let created = 0, rescheduled = 0;
    for (const ev of events) {
      const r = this.store.upsertFromCalendar(parseEvent(ev, this.config.defaultCountryCode));
      if (r.created) created++;
      if (r.rescheduled) { rescheduled++; this.store.log(r.id, 'rescheduled'); }
    }
    const removed = this.store.markRemovedExcept(events.map((e) => e.id), from.toISOString(), to.toISOString());
    return { events: events.length, created, rescheduled, removed };
  }

  // 2) Envía los recordatorios que tocan.
  async sendDueReminders() {
    const now = this.now();
    const until = new Date(now.getTime() + this.config.reminderHoursBefore * H);
    const due = this.store.dueForReminder(now.toISOString(), until.toISOString());
    let sent = 0, failed = 0;
    for (const appt of due) {
      const ok = await this.sendReminder(appt);
      ok ? sent++ : failed++;
    }
    return { due: due.length, sent, failed };
  }

  async sendReminder(appt) {
    const { date, time } = formatDateParts(appt.start_at, this.config.timezone);
    try {
      const { id } = await this.whatsapp.sendReminder({
        to: appt.phone,
        name: firstName(appt.patient_name), // RGPD: solo el nombre de pila, sin mencionar terapia
        business: this.config.business.name || 'tu consulta',
        date,
        time,
        appointmentId: appt.id,
      });
      this.store.markSent(appt.id, id);
      this.store.log(appt.id, 'reminder_sent', id);
      await this.#markCalendar(appt, 'sent');
      return true;
    } catch (err) {
      this.store.markFailed(appt.id, err.message);
      this.store.log(appt.id, 'reminder_failed', err.message);
      return false;
    }
  }

  // 3) Procesa el webhook de WhatsApp (respuestas y estados de entrega).
  async handleWebhook(payload) {
    const { replies, statuses } = parseWebhook(payload);
    const results = [];
    for (const s of statuses) {
      if (s.status === 'failed') {
        const appt = this.store.getByWaMessageId(s.messageId);
        if (appt) {
          this.store.markFailed(appt.id, s.error || 'Entrega fallida');
          this.store.log(appt.id, 'delivery_failed', s.error);
        }
      }
    }
    for (const r of replies) results.push(await this.#handleReply(r));
    return results;
  }

  async #handleReply(reply) {
    const intent = interpretReply(reply);
    // Localiza la cita: por el id en el botón, por el mensaje al que responde o por el teléfono.
    let appt = null;
    const idFromPayload = appointmentIdFromPayload(reply.payload);
    if (idFromPayload) appt = this.store.getById(idFromPayload);
    if (!appt && reply.contextId) appt = this.store.getByWaMessageId(reply.contextId);
    if (!appt) appt = this.store.latestAwaitingByPhone(reply.from);
    if (appt && appt.phone !== reply.from) appt = null; // nunca dejar que otro número cambie una cita ajena

    if (!appt) return { from: reply.from, handled: false, reason: 'no_appointment' };
    if (!intent) {
      this.store.log(appt.id, 'unrecognized_reply');
      await this.#alertTherapist(appt, `💬 ${firstName(appt.patient_name) || 'Un paciente'} te ha escrito por WhatsApp`,
        `Mensaje: "${(reply.text || '').slice(0, 500)}"\nCita: ${this.#when(appt)}. Contéstale desde WhatsApp o marca la cita en el panel.`);
      return { appointmentId: appt.id, handled: false, reason: 'unrecognized' };
    }
    const status = intent === 'confirm' ? 'confirmed' : 'cancelled';
    if (appt.status === status) return { appointmentId: appt.id, handled: true, duplicate: true };

    this.store.setStatus(appt.id, status);
    this.store.log(appt.id, status);
    await this.#markCalendar(appt, status);

    if (status === 'cancelled') {
      await this.#alertTherapist(appt, `❌ ${firstName(appt.patient_name) || 'Un paciente'} ha cancelado`,
        `Cita anulada: ${this.#when(appt)}. El hueco queda libre.`);
    }
    const ack = ackText(status, appt, this.config);
    try { await this.whatsapp.sendText(appt.phone, ack); } catch (err) { this.store.log(appt.id, 'ack_failed', err.message); }
    return { appointmentId: appt.id, handled: true, status };
  }

  #when(appt) {
    const { date, time } = formatDateParts(appt.start_at, this.config.timezone);
    return `${date} a las ${time}`;
  }

  // Aviso en el Google Calendar de la terapeuta: un evento corto ahora mismo con notificación,
  // así le llega al móvil sin plantillas de WhatsApp ni costes.
  async #alertTherapist(appt, summary, description) {
    if (!this.config.therapistAlerts || !this.calendar.isConnected() || !this.calendar.insertEvent) return;
    const start = new Date(this.now().getTime() + 60_000);
    try {
      await this.calendar.insertEvent({
        summary,
        description,
        start: { dateTime: start.toISOString() },
        end: { dateTime: new Date(start.getTime() + 15 * 60_000).toISOString() },
        colorId: '11',
        transparency: 'transparent', // no ocupa hueco en la agenda
        reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 0 }] },
        extendedProperties: { private: { [ALERT_PROP]: '1' } },
      });
      this.store.log(appt.id, 'therapist_alerted');
    } catch (err) {
      this.store.log(appt.id, 'therapist_alert_failed', err.message);
    }
  }

  // La terapeuta marca a mano (p. ej. el paciente llamó por teléfono).
  async setManualStatus(appt, status) {
    this.store.setStatus(appt.id, status);
    this.store.log(appt.id, `${status}_manual`);
    await this.#markCalendar(appt, status);
  }

  async #markCalendar(appt, status) {
    if (!CALENDAR_MARKS[status] || !this.calendar.isConnected()) return;
    try {
      const ev = await this.calendar.getEvent(appt.event_id);
      await this.calendar.patchEvent(appt.event_id, {
        summary: markedSummary(ev.summary, status),
        colorId: CALENDAR_MARKS[status].colorId,
      });
    } catch (err) {
      this.store.log(appt.id, 'calendar_update_failed', err.message);
    }
  }

  // 4) RGPD: borra datos de citas antiguas.
  purgeOld() {
    const cutoff = new Date(this.now().getTime() - this.config.retentionDays * 24 * H).toISOString();
    return this.store.purgeOlderThan(cutoff);
  }

  async tick() {
    if (this.running) return { skipped: 'already_running' };
    this.running = true;
    try {
      const sync = await this.syncCalendar();
      const send = await this.sendDueReminders();
      const purged = this.purgeOld();
      this.store.setSetting('last_tick', { at: this.now().toISOString(), sync, send, purged });
      return { sync, send, purged };
    } catch (err) {
      this.store.log(null, 'tick_failed', err.message);
      this.store.setSetting('last_tick', { at: this.now().toISOString(), error: err.message });
      return { error: err.message };
    } finally {
      this.running = false;
    }
  }
}

// Respuesta automática al paciente (texto libre, gratis dentro de las 24 h).
export function ackText(status, appt, config) {
  const { date, time } = formatDateParts(appt.start_at, config.timezone);
  const name = firstName(appt.patient_name);
  const hi = name ? `, ${name}` : '';
  const place = config.business?.name ? ` en ${config.business.name}` : '';
  if (status === 'confirmed') return `¡Gracias${hi}! Te esperamos el ${date} a las ${time}${place}.`;
  const other = config.business?.phone
    ? `Si quieres otra fecha, llama o escribe al ${config.business.phone}.`
    : 'Si quieres otra fecha, responde a este mensaje.';
  return `Gracias por avisar${hi}. Hemos anulado tu cita del ${date} a las ${time}. ${other}`;
}
