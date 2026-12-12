// Dobles de prueba para Google Calendar y WhatsApp.
export class FakeCalendar {
  constructor(events = []) { this.events = new Map(events.map((e) => [e.id, structuredClone(e)])); this.connected = true; }
  isConnected() { return this.connected; }
  async listEvents(timeMin, timeMax) {
    return [...this.events.values()].filter((e) => {
      const s = e.start.dateTime || e.start.date;
      return s >= timeMin && s < timeMax;
    });
  }
  async getEvent(id) { return structuredClone(this.events.get(id)); }
  async insertEvent(body) { const id = `alert${this.events.size + 1}`; this.events.set(id, { id, ...structuredClone(body) }); (this.inserted ||= []).push(body); return { id }; }
  async patchEvent(id, patch) { Object.assign(this.events.get(id), patch); return this.events.get(id); }
}

export class FakeWhatsApp {
  constructor() { this.sent = []; this.fail = null; }
  async sendReminder(msg) {
    if (this.fail) throw new Error(this.fail);
    const id = `wamid.${this.sent.length + 1}`;
    this.sent.push({ kind: 'template', id, ...msg });
    return { id };
  }
  async sendText(to, text) { this.sent.push({ kind: 'text', to, text }); return { id: 'wamid.text' }; }
  async register(pin) { this.registeredPin = pin; return true; }
}

export function event(id, summary, startIso, description = '') {
  const end = new Date(new Date(startIso).getTime() + 3600_000).toISOString();
  return { id, summary, description, status: 'confirmed', start: { dateTime: startIso }, end: { dateTime: end } };
}

export function buttonWebhook({ from, contextId, payload, text = 'Confirmo' }) {
  return {
    object: 'whatsapp_business_account',
    entry: [{ id: '1', changes: [{ field: 'messages', value: {
      messaging_product: 'whatsapp',
      messages: [{ from, id: 'wamid.in', timestamp: '1', type: 'button', context: { id: contextId }, button: { payload, text } }],
    } }] }],
  };
}
