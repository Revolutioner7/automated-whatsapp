import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { GoogleCalendar } from './google.js';
import { WhatsApp } from './whatsapp.js';
import { ReminderService } from './service.js';
import { startServer } from './app.js';

const config = loadConfig();
const store = openDb(config.dbPath);
const calendar = new GoogleCalendar(config, store);
const whatsapp = new WhatsApp(config);
const service = new ReminderService({ config, store, calendar, whatsapp });

startServer({ config, store, calendar, service });
console.log(`Servidor en ${config.baseUrl} (puerto ${config.port})${config.dryRun ? ' · DRY_RUN activo' : ''}`);
if (!config.dashboardPassword) console.warn('⚠️  DASHBOARD_PASSWORD vacío: el panel está abierto. Ponlo antes de desplegar.');

if (!config.dryRun && config.whatsapp.wabaId) {
  whatsapp.subscribeApp()
    .then(() => { store.log(null, 'whatsapp_subscribed'); console.log('App suscrita a la cuenta de WhatsApp Business'); })
    .catch((err) => { store.log(null, 'whatsapp_subscribe_failed', err.message); console.error(err.message); });
}

const run = () => service.tick().then((r) => console.log('tick', JSON.stringify(r)));
run();
setInterval(run, config.syncIntervalMinutes * 60_000);
