import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Estados de una cita:
//  pending    -> sincronizada, aún no toca enviar recordatorio
//  sent       -> recordatorio enviado, esperando respuesta
//  confirmed  -> el paciente pulsó "Confirmo"
//  cancelled  -> el paciente pulsó "Cancelo"
//  no_phone   -> el evento no tiene teléfono reconocible
//  failed     -> WhatsApp devolvió un error al enviar
//  removed    -> el evento se borró del calendario
export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT NOT NULL UNIQUE,
      patient_name TEXT,
      phone TEXT,
      start_at TEXT NOT NULL,
      end_at TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      wa_message_id TEXT,
      reminder_sent_at TEXT,
      responded_at TEXT,
      last_error TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_appt_start ON appointments(start_at);
    CREATE INDEX IF NOT EXISTS idx_appt_wamid ON appointments(wa_message_id);
    CREATE TABLE IF NOT EXISTS events_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL DEFAULT (datetime('now')),
      appointment_id INTEGER,
      kind TEXT NOT NULL,
      detail TEXT
    );
  `);
  return new Store(db);
}

export class Store {
  constructor(db) { this.db = db; }

  getSetting(key) {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row ? JSON.parse(row.value) : null;
  }
  setSetting(key, value) {
    this.db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, JSON.stringify(value));
  }

  log(appointmentId, kind, detail = null) {
    this.db.prepare('INSERT INTO events_log(appointment_id, kind, detail) VALUES(?, ?, ?)')
      .run(appointmentId ?? null, kind, detail == null ? null : String(detail).slice(0, 500));
  }
  recentLog(limit = 30) {
    return this.db.prepare('SELECT * FROM events_log ORDER BY id DESC LIMIT ?').all(limit);
  }

  getByEventId(eventId) { return this.db.prepare('SELECT * FROM appointments WHERE event_id = ?').get(eventId); }
  getById(id) { return this.db.prepare('SELECT * FROM appointments WHERE id = ?').get(id); }
  getByWaMessageId(wamid) { return this.db.prepare('SELECT * FROM appointments WHERE wa_message_id = ?').get(wamid); }

  // Último recordatorio enviado a un teléfono que aún espera respuesta.
  latestAwaitingByPhone(phone) {
    return this.db.prepare(`SELECT * FROM appointments WHERE phone = ? AND status = 'sent'
      ORDER BY reminder_sent_at DESC LIMIT 1`).get(phone);
  }

  // Inserta o actualiza una cita a partir del calendario. Si cambió la hora,
  // vuelve a 'pending' para que se envíe un nuevo recordatorio.
  upsertFromCalendar({ eventId, patientName, phone, startAt, endAt }) {
    const existing = this.getByEventId(eventId);
    if (!existing) {
      const status = phone ? 'pending' : 'no_phone';
      const r = this.db.prepare(`INSERT INTO appointments(event_id, patient_name, phone, start_at, end_at, status)
        VALUES(?, ?, ?, ?, ?, ?)`).run(eventId, patientName, phone, startAt, endAt, status);
      return { id: Number(r.lastInsertRowid), created: true };
    }
    let status = existing.status;
    const timeChanged = existing.start_at !== startAt;
    if (!phone) status = 'no_phone';
    else if (existing.status === 'no_phone' || existing.status === 'removed') status = 'pending';
    else if (timeChanged) status = 'pending'; // cita movida: hay que volver a preguntar
    const reset = status === 'pending' && existing.status !== 'pending';
    this.db.prepare(`UPDATE appointments SET patient_name = ?, phone = ?, start_at = ?, end_at = ?, status = ?,
        wa_message_id = CASE WHEN ? THEN NULL ELSE wa_message_id END,
        reminder_sent_at = CASE WHEN ? THEN NULL ELSE reminder_sent_at END,
        responded_at = CASE WHEN ? THEN NULL ELSE responded_at END,
        updated_at = datetime('now') WHERE id = ?`)
      .run(patientName, phone, startAt, endAt, status, reset ? 1 : 0, reset ? 1 : 0, reset ? 1 : 0, existing.id);
    return { id: existing.id, created: false, rescheduled: reset && timeChanged };
  }

  markRemovedExcept(eventIds, fromIso, toIso) {
    const rows = this.db.prepare(`SELECT id, event_id FROM appointments WHERE start_at >= ? AND start_at < ? AND status != 'removed'`)
      .all(fromIso, toIso);
    const keep = new Set(eventIds);
    let n = 0;
    for (const r of rows) {
      if (!keep.has(r.event_id)) {
        this.setStatus(r.id, 'removed');
        n++;
      }
    }
    return n;
  }

  // Citas a las que toca enviar recordatorio: pendientes, con teléfono, que empiezan
  // entre ahora y ahora + horas de antelación.
  dueForReminder(nowIso, untilIso) {
    return this.db.prepare(`SELECT * FROM appointments WHERE status = 'pending' AND phone IS NOT NULL
      AND start_at > ? AND start_at <= ? ORDER BY start_at`).all(nowIso, untilIso);
  }

  markSent(id, wamid) {
    this.db.prepare(`UPDATE appointments SET status = 'sent', wa_message_id = ?, reminder_sent_at = datetime('now'),
      last_error = NULL, updated_at = datetime('now') WHERE id = ?`).run(wamid, id);
  }
  markFailed(id, error) {
    this.db.prepare(`UPDATE appointments SET status = 'failed', last_error = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(String(error).slice(0, 500), id);
  }
  setStatus(id, status) {
    const responded = status === 'confirmed' || status === 'cancelled';
    this.db.prepare(`UPDATE appointments SET status = ?, responded_at = CASE WHEN ? THEN datetime('now') ELSE responded_at END,
      updated_at = datetime('now') WHERE id = ?`).run(status, responded ? 1 : 0, id);
  }

  listBetween(fromIso, toIso) {
    return this.db.prepare('SELECT * FROM appointments WHERE start_at >= ? AND start_at < ? ORDER BY start_at').all(fromIso, toIso);
  }

  // RGPD: borra citas y registros antiguos.
  purgeOlderThan(iso) {
    const r = this.db.prepare('DELETE FROM appointments WHERE start_at < ?').run(iso);
    this.db.prepare(`DELETE FROM events_log WHERE at < datetime(?)`).run(iso.replace('T', ' ').replace(/\..*$/, ''));
    return Number(r.changes);
  }
}
