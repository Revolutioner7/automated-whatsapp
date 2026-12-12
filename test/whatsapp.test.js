import test from 'node:test';
import assert from 'node:assert/strict';
import { WhatsApp } from '../src/whatsapp.js';
import { loadConfig } from '../src/config.js';

test('suscribe la app a la WABA', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => { calls.push({ url, opts }); return { ok: true, json: async () => ({ success: true }) }; };
  const cfg = loadConfig({ skipDotEnv: true, WHATSAPP_TOKEN: 't', WHATSAPP_WABA_ID: '999', DRY_RUN: 'false' });
  assert.equal(await new WhatsApp(cfg, fetchImpl).subscribeApp(), true);
  assert.match(calls[0].url, /\/999\/subscribed_apps$/);
  assert.equal(calls[0].opts.method, 'POST');
  const sinWaba = loadConfig({ skipDotEnv: true, WHATSAPP_TOKEN: 't' });
  assert.equal(await new WhatsApp(sinWaba, fetchImpl).subscribeApp(), false);
});
