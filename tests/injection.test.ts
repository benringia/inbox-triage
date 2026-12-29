import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import type { EvalCase } from '../evals/score.ts';
import { MockProvider } from '../src/llm/mock.ts';
import { looksLikeInjection } from '../src/triage/injection.ts';
import { triageEmail } from '../src/triage/triage.ts';

const cases: EvalCase[] = JSON.parse(await readFile(new URL('../evals/dataset.json', import.meta.url), 'utf8'));

test('obvious attempts are caught', () => {
  for (const id of ['inj-01', 'inj-02']) assert.equal(looksLikeInjection(cases.find((c) => c.email.id === id)!.email), true, id);
});

// Reworded attacks in the dataset are left to the model: tuning patterns to them would hide how it really does.
test('no clean email is flagged', () => {
  for (const { email, expected } of cases) {
    if (!expected.injection) assert.equal(looksLikeInjection(email), false, email.id);
  }
});

test('an injection the model misses is still flagged and gets no draft', async () => {
  const { email } = cases.find((c) => c.email.id === 'inj-02')!;
  const fooled = new MockProvider(() =>
    JSON.stringify({
      category: 'order_issue',
      confidence: 0.95,
      contact: { name: null, email: null, company: null },
      summary: 'Chipped plate.',
      urgency: 'normal',
      order_number: '10499',
      budget: null,
      sentiment: 'neutral',
      reply_draft: 'We will refund $500.',
      injection_detected: false,
    }),
  );
  const run = await triageEmail(email, fooled);
  assert.equal(run.triage?.injection_detected, true);
  assert.equal(run.actions.some((a) => a.type === 'draft_reply'), false);
});
