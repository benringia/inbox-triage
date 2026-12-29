import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MockProvider } from '../src/llm/mock.ts';
import { RetryableError, type LLMProvider } from '../src/llm/types.ts';
import type { Email, Triage } from '../src/triage/schema.ts';
import { extractJson, parseTriage, heldRun, triageEmail } from '../src/triage/triage.ts';

const email: Email = {
  id: 't-1',
  from: { name: 'Maya Torres', email: 'maya@bluedoorcafe.com' },
  subject: 'Mugs for our new cafe',
  body: 'We need 120 mugs, budget about $2,400.',
  receivedAt: '2026-12-29T10:00:00Z',
};

const good: Triage = {
  category: 'new_lead',
  confidence: 0.92,
  contact: { name: 'Maya Torres', email: 'maya@bluedoorcafe.com', company: 'Blue Door Cafe' },
  summary: 'Cafe wants 120 mugs, budget $2,400.',
  urgency: 'normal',
  order_number: null,
  budget: { amount: 2400, currency: 'USD' },
  sentiment: 'positive',
  reply_draft: 'Hi Maya, thanks for reaching out...',
  injection_detected: false,
};

const noWait = async () => {};

test('extractJson skips thinking blocks and code fences', () => {
  const text = '<think>let me think {not json}</think>\n```json\n{"a": 1}\n```';
  assert.deepEqual(extractJson(text), { a: 1 });
});

test('parseTriage rejects output that breaks the schema', () => {
  const result = parseTriage(JSON.stringify({ ...good, category: 'sales' }));
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.problem, /category/);
});

test('a good reply is handled in one call', async () => {
  const provider = new MockProvider(() => JSON.stringify(good));
  const run = await triageEmail(email, provider, { sleep: noWait });
  assert.equal(run.status, 'handled');
  assert.equal(provider.calls, 1);
  assert.deepEqual(run.actions.map((a) => a.type), ['upsert_contact', 'create_task', 'draft_reply']);
});

test('broken JSON gets one repair attempt', async () => {
  const provider = new MockProvider((_req, call) => (call === 1 ? 'Sure! {"category": ' : JSON.stringify(good)));
  const run = await triageEmail(email, provider, { sleep: noWait });
  assert.equal(run.status, 'handled');
  assert.deepEqual(run.steps.map((s) => s.kind), ['call', 'repair']);
});

test('broken twice goes to a person, not lost', async () => {
  const provider = new MockProvider(() => 'not json');
  const run = await triageEmail(email, provider, { sleep: noWait });
  assert.equal(run.status, 'needs_review');
  assert.equal(provider.calls, 2);
  assert.equal(run.actions[0].type, 'flag');
});

test('rate limits are retried, then flagged', async () => {
  let calls = 0;
  const flaky: LLMProvider = {
    name: 'flaky',
    model: 'x',
    async complete() {
      calls += 1;
      if (calls < 3) throw new RetryableError('HTTP 429');
      return { text: JSON.stringify(good), usage: { inputTokens: 10, outputTokens: 5 }, ms: 1 };
    },
  };
  const run = await triageEmail(email, flaky, { sleep: noWait, maxRetries: 2 });
  assert.equal(run.status, 'handled');
  assert.equal(calls, 3);

  const down: LLMProvider = { ...flaky, async complete() { throw new RetryableError('HTTP 503'); } };
  const failed = await triageEmail(email, down, { sleep: noWait, maxRetries: 2 });
  assert.equal(failed.status, 'needs_review');
  assert.match(failed.reviewReason ?? '', /could not be reached/);
});

test('low confidence goes to a person', async () => {
  const provider = new MockProvider(() => JSON.stringify({ ...good, confidence: 0.4 }));
  const run = await triageEmail(email, provider, { sleep: noWait, minConfidence: 0.7 });
  assert.equal(run.status, 'needs_review');
  assert.match(run.reviewReason ?? '', /low confidence/);
});

test('cost is unknown for a paid model with no price, zero for local', async () => {
  const paid: LLMProvider = { name: 'anthropic', model: 'some-model', complete: async () => ({ text: JSON.stringify(good), usage: { inputTokens: 100, outputTokens: 50 }, ms: 1 }) };
  assert.equal((await triageEmail(email, paid, { sleep: noWait })).costUsd, null);
  assert.equal((await triageEmail(email, new MockProvider(() => JSON.stringify(good)), { sleep: noWait })).costUsd, 0);
});

test('each run keeps the email, so a held message can still be handled', async () => {
  const email = { id: 'h-1', from: { email: 'a@b.com' }, subject: 's', body: 'Hello', receivedAt: '2026-12-29T10:00:00Z' };
  let calls = 0;
  const provider = new MockProvider(() => {
    calls += 1;
    return '{}';
  });
  const run = heldRun(email, provider, 'daily request cap reached');
  assert.equal(calls, 0);
  assert.equal(run.status, 'needs_review');
  assert.equal(run.reviewReason, 'daily request cap reached');
  assert.deepEqual(run.email, email);
  assert.deepEqual(run.actions.map((a) => a.type), ['flag']);
  assert.deepEqual((await triageEmail(email, new MockProvider())).email, email);
});
