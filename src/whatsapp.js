import crypto from 'node:crypto';

// Cliente de la API oficial WhatsApp Cloud (Meta).
export class WhatsApp {
  constructor(config, fetchImpl = globalThis.fetch) {
    this.cfg = config.whatsapp;
    this.dryRun = config.dryRun;
    this.fetch = fetchImpl;
  }

  // Envía la plantilla de recordatorio. La plantilla aprobada en Meta debe tener:
  //   Cuerpo: "Hola {{1}}, te recordamos tu cita del {{2}} a las {{3}}. ¿Nos confirmas si vienes?"
  //   Botones de respuesta rápida: [0] "Confirmo"  [1] "Cancelo"
  // Las cargas (payload) llevan el id interno para saber a qué cita responde.
  // Con WHATSAPP_TEMPLATE_BUSINESS=true se usa la plantilla v2:
  //   "Hola {{1}}, te recordamos tu cita con {{2}} el {{3}} a las {{4}}. ¿Nos confirmas si vienes?"
  async sendReminder({ to, name, business, date, time, appointmentId }) {
    const params = this.cfg.templateBusiness ? [name, business, date, time] : [name, date, time];
    const body = {
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: this.cfg.templateName,
        language: { code: this.cfg.templateLang },
        components: [
          { type: 'body', parameters: params.map((text) => ({ type: 'text', text: text || '-' })) },
          { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: `CONFIRM:${appointmentId}` }] },
          { type: 'button', sub_type: 'quick_reply', index: '1', parameters: [{ type: 'payload', payload: `CANCEL:${appointmentId}` }] },
        ],
      },
    };
    return this.#send(body);
  }

  // Mensaje de texto libre (gratis dentro de las 24 h siguientes a que el paciente escriba).
  async sendText(to, text) {
    return this.#send({ messaging_product: 'whatsapp', to, type: 'text', text: { body: text } });
  }

  // Registra el número en Cloud API (lo pide Meta si da el error 133010 "Account not registered").
  // El PIN de 6 dígitos queda como verificación en dos pasos del número.
  async register(pin) {
    const url = `https://graph.facebook.com/${this.cfg.graphVersion}/${this.cfg.phoneNumberId}/register`;
    const res = await this.fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', pin }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = json.error || {};
      throw new Error(`WhatsApp ${res.status} (${err.code ?? '?'}): ${err.error_user_msg || err.message || 'error'}`);
    }
    return true;
  }

  // Suscribe esta app a la cuenta de WhatsApp Business (WABA). Sin esto Meta no envía
  // al webhook los mensajes reales (pulsaciones de Confirmo/Cancelo), solo las pruebas del panel.
  async subscribeApp() {
    if (!this.cfg.wabaId || !this.cfg.token) return false;
    const url = `https://graph.facebook.com/${this.cfg.graphVersion}/${this.cfg.wabaId}/subscribed_apps`;
    const res = await this.fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${this.cfg.token}` } });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = json.error || {};
      throw new Error(`WhatsApp ${res.status} (${err.code ?? '?'}): ${err.error_user_msg || err.message || 'error'}`);
    }
    return true;
  }

  async #send(body) {
    if (this.dryRun) {
      console.log('[DRY_RUN] WhatsApp →', JSON.stringify(body));
      return { id: `dryrun.${crypto.randomUUID()}` };
    }
    const url = `https://graph.facebook.com/${this.cfg.graphVersion}/${this.cfg.phoneNumberId}/messages`;
    const res = await this.fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = json.error || {};
      throw new Error(`WhatsApp ${res.status} (${err.code ?? '?'}): ${err.error_user_msg || err.message || 'error'}`);
    }
    return { id: json.messages?.[0]?.id };
  }
}

// Comprueba la firma X-Hub-Signature-256 que Meta añade a cada webhook.
export function verifySignature(rawBody, header, appSecret) {
  if (!appSecret || !header || !header.startsWith('sha256=')) return false;
  const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const given = header.slice('sha256='.length);
  if (given.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(given, 'hex'), Buffer.from(expected, 'hex'));
}

// Extrae del webhook las respuestas de los pacientes y los cambios de estado de envío.
export function parseWebhook(payload) {
  const replies = [];
  const statuses = [];
  for (const entry of payload?.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      for (const m of v.messages || []) {
        let payloadStr = null;
        let text = null;
        if (m.type === 'button') { payloadStr = m.button?.payload ?? null; text = m.button?.text ?? null; }
        else if (m.type === 'interactive') {
          const r = m.interactive?.button_reply || m.interactive?.list_reply;
          payloadStr = r?.id ?? null; text = r?.title ?? null;
        } else if (m.type === 'text') { text = m.text?.body ?? null; }
        replies.push({ from: m.from, messageId: m.id, contextId: m.context?.id ?? null, type: m.type, payload: payloadStr, text });
      }
      for (const s of v.statuses || []) {
        statuses.push({ messageId: s.id, status: s.status, error: s.errors?.[0]?.title || s.errors?.[0]?.message || null });
      }
    }
  }
  return { replies, statuses };
}

// Decide qué quiere decir una respuesta: 'confirm', 'cancel' o null.
export function interpretReply({ payload, text }) {
  const p = (payload || '').toUpperCase();
  if (p.startsWith('CONFIRM')) return 'confirm';
  if (p.startsWith('CANCEL')) return 'cancel';
  const t = `${payload || ''} ${text || ''}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  if (/\b(cancelo|cancelar|anular|no puedo|no podre|no voy)\b/.test(t)) return 'cancel';
  if (/\b(confirmo|confirmar|confirmado|si|vale|ok|alli estare|voy)\b/.test(t)) return 'confirm';
  return null;
}

export function appointmentIdFromPayload(payload) {
  const m = /^(?:CONFIRM|CANCEL):(\d+)$/i.exec(payload || '');
  return m ? Number(m[1]) : null;
}
