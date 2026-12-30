import { createProvider } from '../llm/index.ts';
import { loadShopInfo } from '../shop.ts';
import { createDraftStore } from '../store/drafts.ts';
import { saverFromEnv, supabaseFromEnv } from '../store/supabase.ts';
import { syncRuns } from '../store/sync.ts';
import { createRunStore } from '../store/runs.ts';
import { createApp } from './app.ts';
import { createAuth, dashboardFromEnv, supabaseSignIn } from './auth.ts';
import { sendSettings } from './outbox.ts';
import { recoverPending } from './recover.ts';

try {
  process.loadEnvFile();
} catch {
  // No .env: the settings can come from the environment.
}

const secret = process.env.WEBHOOK_SECRET ?? '';
if (secret.length < 16) {
  console.error('WEBHOOK_SECRET must be set to at least 16 characters (see .env.example).');
  process.exit(1);
}

const whole = (name: string, fallback: number): number => {
  const value = Number(process.env[name] || fallback);
  if (!Number.isInteger(value) || value < 0) {
    console.error(`${name} must be a whole number.`);
    process.exit(1);
  }
  return value;
};

const host = process.env.HOST || '127.0.0.1';
const port = whole('PORT', 8787);
const dailyCap = whole('DAILY_REQUEST_CAP', 50);
const minConfidence = Number(process.env.MIN_CONFIDENCE || 0.7);
// NaN would compare false and mark every unsure reply as handled.
if (!(minConfidence >= 0 && minConfidence <= 1)) {
  console.error('MIN_CONFIDENCE must be a number from 0 to 1, like 0.7.');
  process.exit(1);
}
const provider = createProvider();
const shopInfo = await loadShopInfo();
const save = saverFromEnv();
const supabase = supabaseFromEnv();

const approvalSecret = process.env.APPROVAL_SECRET || undefined;
if (approvalSecret && (approvalSecret.length < 16 || approvalSecret === secret)) {
  console.error('APPROVAL_SECRET must be at least 16 characters and differ from WEBHOOK_SECRET.');
  process.exit(1);
}

const live = dashboardFromEnv();
const dashboard = live && {
  auth: createAuth({ signIn: supabaseSignIn(live.url, live.publishableKey), ownerEmail: live.ownerEmail }),
  runs: createRunStore(live.url, live.key),
};

const drafts = supabase && createDraftStore(supabase.url, supabase.key);
const settings = sendSettings();
const sending = settings && drafts && { ...settings, store: drafts };

const dataDir = 'data/runs';
const startedAt = new Date().toISOString();

createApp({
  provider,
  secret,
  dailyCap,
  dataDir,
  minConfidence,
  shopInfo,
  save,
  approvalSecret,
  drafts,
  sending,
  dashboard,
}).listen(port, host, () => {
  console.log(`Webhook on http://${host}:${port}/webhook/message with ${provider.name} (${provider.model}), cap ${dailyCap} a day`);
  console.log(approvalSecret ? 'Approval queue on /drafts' : 'Approval queue off: set APPROVAL_SECRET');
  console.log(dashboard ? 'Live dashboard on /api' : 'Live dashboard off: set SUPABASE_PUBLISHABLE_KEY and OWNER_EMAIL');
  const only = sending?.onlyTo.length ? `, only to ${sending.onlyTo.length} address(es)` : '';
  console.log(sending ? `Sending on${only}` : 'Sending off: set SEND_SECRET (and the database) to send approved replies');
  // Only once the port is ours: a second copy started by mistake must not touch the first one's messages.
  recoverPending(provider, dataDir, startedAt)
    .then((count) => count && console.log(`Held ${count} unfinished message(s) from before the restart: see the run log.`))
    .catch((err: Error) => console.error(`could not recover pending messages: ${err.message}`))
    // Catches up anything the database missed, including what was just recovered.
    .then(() => save && syncRuns(dataDir, save))
    .then((result) => result && console.log(`Database: added ${result.added}, failed ${result.failed}`))
    .catch((err: Error) => console.error(`could not sync to the database: ${err.message}`));
});
