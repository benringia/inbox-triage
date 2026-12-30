import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createProvider } from './llm/index.ts';
import { loadShopInfo } from './shop.ts';
import { logRun } from './store/runLog.ts';
import { EmailSchema, type Email } from './triage/schema.ts';
import { triageEmail } from './triage/triage.ts';

try {
  process.loadEnvFile();
} catch {
  // No .env: fine for the mock provider.
}

async function loadEmails(path: string): Promise<Email[]> {
  const info = await stat(path);
  const files = info.isDirectory()
    ? (await readdir(path)).filter((f) => f.endsWith('.json')).sort().map((f) => join(path, f))
    : [path];
  const emails: Email[] = [];
  for (const file of files) {
    emails.push(EmailSchema.parse(JSON.parse(await readFile(file, 'utf8'))));
  }
  return emails;
}

const target = process.argv[2] ?? 'data/inbox';
const provider = createProvider();
const minConfidence = Number(process.env.MIN_CONFIDENCE ?? 0.7);
const emails = await loadEmails(target);
const shopInfo = await loadShopInfo();

console.log(`Triaging ${emails.length} message(s) with ${provider.name} (${provider.model})\n`);

for (const email of emails) {
  const run = await triageEmail(email, provider, { minConfidence, shopInfo });
  await logRun(run);
  const label = run.triage ? `${run.triage.category} ${run.triage.confidence.toFixed(2)}` : 'no triage';
  const cost = run.costUsd === null ? 'cost unknown' : `$${run.costUsd.toFixed(5)}`;
  console.log(`${email.id}  ${email.subject}`);
  console.log(`  ${run.status === 'handled' ? 'handled' : 'NEEDS REVIEW'} · ${label} · ${run.ms} ms · ${run.usage.inputTokens + run.usage.outputTokens} tokens · ${cost}`);
  if (run.reviewReason) console.log(`  reason: ${run.reviewReason}`);
  for (const action of run.actions) {
    const detail = 'reason' in action ? action.reason : 'title' in action ? action.title : 'to' in action ? `to ${action.to}` : action.email;
    console.log(`  - ${action.type}: ${detail}`);
    if (action.type === 'draft_reply') {
      for (const warning of action.warnings) console.log(`    CHECK BEFORE SENDING: draft ${warning}`);
    }
  }
  console.log('');
}
