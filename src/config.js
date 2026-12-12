import fs from 'node:fs';

// Carga mínima de .env sin dependencias.
function loadDotEnv(path = '.env') {
  if (!fs.existsSync(path)) return;
  for (const line of fs.readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

export function loadConfig(overrides = {}) {
  if (!overrides.skipDotEnv) loadDotEnv();
  const e = { ...process.env, ...overrides };
  const num = (v, d) => (v === undefined || v === '' ? d : Number(v));
  return {
    port: num(e.PORT, 3000),
    baseUrl: (e.BASE_URL || 'http://localhost:3000').replace(/\/$/, ''),
    dashboardPassword: e.DASHBOARD_PASSWORD || '',
    dbPath: e.DB_PATH || './data/citas.db',
    timezone: e.TIMEZONE || 'Europe/Madrid',
    defaultCountryCode: e.DEFAULT_COUNTRY_CODE || '34',
    dryRun: String(e.DRY_RUN ?? 'true') !== 'false',
    reminderHoursBefore: num(e.REMINDER_HOURS_BEFORE, 24),
    syncIntervalMinutes: num(e.SYNC_INTERVAL_MINUTES, 5),
    syncDaysAhead: num(e.SYNC_DAYS_AHEAD, 7),
    retentionDays: num(e.RETENTION_DAYS, 30),
    whatsapp: {
      token: e.WHATSAPP_TOKEN || '',
      phoneNumberId: e.WHATSAPP_PHONE_NUMBER_ID || '',
      wabaId: e.WHATSAPP_WABA_ID || '',
      appSecret: e.WHATSAPP_APP_SECRET || '',
      verifyToken: e.WHATSAPP_VERIFY_TOKEN || '',
      templateName: e.WHATSAPP_TEMPLATE_NAME || 'recordatorio_cita',
      templateLang: e.WHATSAPP_TEMPLATE_LANG || 'es',
      templateBusiness: String(e.WHATSAPP_TEMPLATE_BUSINESS ?? 'false') === 'true',
      graphVersion: e.GRAPH_API_VERSION || 'v23.0',
    },
    business: { name: e.BUSINESS_NAME || '', phone: e.BUSINESS_PHONE || '' },
    therapistAlerts: String(e.THERAPIST_ALERTS ?? 'true') !== 'false',
    android: {
      packageName: e.ANDROID_PACKAGE || '',
      // Huellas SHA-256 del certificado de firma (separadas por comas), tal como las da Google Play Console.
      certFingerprints: (e.ANDROID_CERT_SHA256 || '').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean),
    },
    privacy: { owner: e.PRIVACY_OWNER || '', email: e.PRIVACY_EMAIL || '' },
    google: {
      clientId: e.GOOGLE_CLIENT_ID || '',
      clientSecret: e.GOOGLE_CLIENT_SECRET || '',
      calendarId: e.GOOGLE_CALENDAR_ID || 'primary',
    },
  };
}
