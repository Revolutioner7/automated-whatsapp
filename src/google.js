// Cliente mínimo de Google Calendar con fetch (sin SDK).
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/calendar/v3';
// calendar.events: leer y modificar eventos (para marcar ✅/❌). No pide acceso a nada más.
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';

export class GoogleCalendar {
  constructor(config, store, fetchImpl = globalThis.fetch) {
    this.cfg = config.google;
    this.redirectUri = `${config.baseUrl}/auth/google/callback`;
    this.store = store;
    this.fetch = fetchImpl;
  }

  isConnected() { return !!this.store.getSetting('google_tokens')?.refresh_token; }

  authUrl(state) {
    const p = new URLSearchParams({
      client_id: this.cfg.clientId,
      redirect_uri: this.redirectUri,
      response_type: 'code',
      scope: SCOPE,
      access_type: 'offline',
      prompt: 'consent',
      state,
    });
    return `${AUTH_URL}?${p}`;
  }

  async exchangeCode(code) {
    const tokens = await this.#tokenRequest({
      code,
      client_id: this.cfg.clientId,
      client_secret: this.cfg.clientSecret,
      redirect_uri: this.redirectUri,
      grant_type: 'authorization_code',
    });
    this.#saveTokens(tokens);
  }

  async #accessToken() {
    const t = this.store.getSetting('google_tokens');
    if (!t) throw new Error('Google Calendar no está conectado');
    if (t.access_token && t.expires_at > Date.now() + 60_000) return t.access_token;
    const fresh = await this.#tokenRequest({
      refresh_token: t.refresh_token,
      client_id: this.cfg.clientId,
      client_secret: this.cfg.clientSecret,
      grant_type: 'refresh_token',
    });
    this.#saveTokens({ ...fresh, refresh_token: fresh.refresh_token || t.refresh_token });
    return fresh.access_token;
  }

  async #tokenRequest(body) {
    const res = await this.fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(`Google OAuth: ${json.error_description || json.error || res.status}`);
    return json;
  }

  #saveTokens(t) {
    const prev = this.store.getSetting('google_tokens') || {};
    this.store.setSetting('google_tokens', {
      access_token: t.access_token,
      refresh_token: t.refresh_token || prev.refresh_token,
      expires_at: Date.now() + (t.expires_in || 3600) * 1000,
    });
  }

  async #api(method, path, { query, body } = {}) {
    const token = await this.#accessToken();
    const url = `${API}${path}${query ? `?${new URLSearchParams(query)}` : ''}`;
    const res = await this.fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = res.status === 204 ? {} : await res.json();
    if (!res.ok) throw new Error(`Google Calendar ${res.status}: ${json.error?.message || 'error'}`);
    return json;
  }

  async listEvents(timeMin, timeMax) {
    const items = [];
    let pageToken;
    do {
      const query = { timeMin, timeMax, singleEvents: 'true', orderBy: 'startTime', maxResults: '250' };
      if (pageToken) query.pageToken = pageToken;
      const page = await this.#api('GET', `/calendars/${encodeURIComponent(this.cfg.calendarId)}/events`, { query });
      items.push(...(page.items || []));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return items;
  }

  async getEvent(eventId) {
    return this.#api('GET', `/calendars/${encodeURIComponent(this.cfg.calendarId)}/events/${encodeURIComponent(eventId)}`);
  }

  async insertEvent(body) {
    return this.#api('POST', `/calendars/${encodeURIComponent(this.cfg.calendarId)}/events`, { body });
  }

  async patchEvent(eventId, patch) {
    return this.#api('PATCH', `/calendars/${encodeURIComponent(this.cfg.calendarId)}/events/${encodeURIComponent(eventId)}`, { body: patch });
  }
}

// Los avisos que crea la app llevan esta marca para no tratarlos como citas.
export const ALERT_PROP = 'citasAlert';
export const isAlertEvent = (ev) => ev?.extendedProperties?.private?.[ALERT_PROP] === '1';

// Marca visual en el calendario de la terapeuta.
// colorId de Google: 10 = verde (Albahaca), 11 = rojo (Tomate), 5 = amarillo (Plátano).
export const CALENDAR_MARKS = {
  sent: { emoji: '⏳', colorId: '5' },
  confirmed: { emoji: '✅', colorId: '10' },
  cancelled: { emoji: '❌', colorId: '11' },
};

export function markedSummary(summary, status) {
  const clean = (summary || '').replace(/^\s*(✅|❌|⏳)\s*/u, '');
  const mark = CALENDAR_MARKS[status];
  return mark ? `${mark.emoji} ${clean}` : clean;
}
