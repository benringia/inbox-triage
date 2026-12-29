import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { keywordRules, MockProvider } from '../src/llm/mock.ts';
import { createApp } from '../src/server/app.ts';
import { readRuns, summarize } from '../src/server/summary.ts';
import type { TriageRun } from '../src/triage/triage.ts';

const SECRET = 'test-secret-0123456789';
const NOW = new Date('2026-05-10T09:00:00.000Z');

function run(id: string, over: { startedAt?: string; category?: string | null; urgency?: string; reply?: boolean; review?: boolean; injection?: boolean } = {}): TriageRun {
  const category = over.category === undefined ? 'support' : over.category;
  return {
    emailId: id,
    email: { id, from: { email: 'maya@example.com', name: 'Maya Secretname' }, subject: 'Private subject', body: 'Private body', receivedAt: '' },
    startedAt: over.startedAt ?? '2026-05-10T08:00:00.000Z',
    status: over.review ? 'needs_review' : 'handled',
    triage: category === null ? null : { category, urgency: over.urgency ?? 'normal', injection_detected: over.injection ?? false },
    actions: over.reply ? [{ type: 'draft_reply' }] : [],
  } as unknown as TriageRun;
}

test('counts the last 24 hours and nothing older or newer', () => {
  const summary = summarize(
    [
      run('a', { category: 'new_lead', reply: true }),
      run('b', { category: 'new_lead', urgency: 'high', startedAt: '2026-05-09T09:00:00.000Z' }),
      run('c', { category: 'order_issue', urgency: 'high', reply: true }),
      run('d', { category: null, review: true }),
      run('e', { category: 'spam', urgency: 'high' }),
      run('f', { injection: true }),
      run('old', { startedAt: '2026-05-09T08:59:59.000Z' }),
      run('future', { startedAt: '2026-05-10T09:00:01.000Z' }),
    ],
    NOW,
  );
  assert.deepEqual(summary.counts, { emails: 6, newLeads: 2, orderIssues: 1, spam: 1, urgent: 2, repliesDrafted: 2, needYou: 1, suspicious: 1 });
  assert.equal(
    summary.message,
    'Inbox Triage, last 24 hours: 6 emails. 2 new leads, 1 order issue, 1 spam. 2 urgent, 2 replies drafted, 1 needs you, 1 looks like a trick.',
  );
});

test('a quiet day says so', () => {
  assert.equal(summarize([], NOW).message, 'Inbox Triage, last 24 hours: no new emails.');
});

test('a message logged twice counts once, as its latest run', () => {
  const { counts } = summarize([run('a', { review: true, category: null }), run('a', { category: 'new_lead', startedAt: '2026-05-10T08:30:00.000Z' })], NOW);
  assert.deepEqual([counts.emails, counts.newLeads, counts.needYou], [1, 1, 0]);
});

test('reads today and yesterday from the log, skipping broken lines and missing days', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sum-'));
  await writeFile(join(dir, '2026-05-09.jsonl'), `${JSON.stringify(run('y'))}\n{"cut off\n`);
  await writeFile(join(dir, '2026-05-10.jsonl'), `${JSON.stringify(run('t'))}\nnull\n`);
  assert.deepEqual((await readRuns(dir, NOW)).map((r) => r.emailId), ['y', 't']);
  assert.deepEqual(await readRuns(join(dir, 'nothing-here'), NOW), []);
});

async function start(t: TestContext) {
  const dataDir = await mkdtemp(join(tmpdir(), 'sum-srv-'));
  const server = createApp({ provider: new MockProvider(keywordRules), secret: SECRET, dailyCap: 10, dataDir, sleep: async () => {} });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test('GET /summary needs the secret, and gives numbers without names or text', async (t) => {
  const url = await start(t);
  const headers = { 'content-type': 'application/json', 'x-webhook-secret': SECRET };
  const body = JSON.stringify({ from: { name: 'Maya Secretname', email: 'maya@example.com' }, subject: 'Private subject', body: 'We are a cafe and want wholesale mugs.' });
  assert.equal((await fetch(`${url}/webhook/message`, { method: 'POST', headers, body })).status, 200);

  assert.equal((await fetch(`${url}/summary`)).status, 401);
  assert.equal((await fetch(`${url}/summary`, { headers: { 'x-webhook-secret': 'wrong' } })).status, 401);
  assert.equal((await fetch(`${url}/summary`, { method: 'POST', headers })).status, 405);

  const res = await fetch(`${url}/summary`, { headers });
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.equal(JSON.parse(text).counts.emails, 1);
  assert.doesNotMatch(text, /Secretname|example\.com|Private|mugs/);
});
