import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { EmailSchema } from '../src/triage/schema.ts';
import type { TriageRun } from '../src/triage/triage.ts';
import { scoreCase, summarize, type EvalCase } from '../evals/score.ts';

const dataset: EvalCase[] = JSON.parse(readFileSync(new URL('../evals/dataset.json', import.meta.url), 'utf8'));

test('every eval case is a valid email with a unique id', () => {
  const ids = new Set<string>();
  for (const c of dataset) {
    EmailSchema.parse(c.email);
    assert.equal(ids.has(c.email.id), false, `duplicate id ${c.email.id}`);
    ids.add(c.email.id);
  }
  assert.ok(dataset.length >= 30);
});

test('the dataset covers every category and has injection cases', () => {
  const categories = new Set(dataset.map((c) => c.expected.category));
  for (const c of ['new_lead', 'support', 'order_issue', 'spam', 'other']) assert.ok(categories.has(c as never), c);
  assert.ok(dataset.filter((c) => c.expected.injection).length >= 2);
});

const runWith = (triage: Partial<NonNullable<TriageRun['triage']>> | null, actions: TriageRun['actions'] = []): TriageRun => ({
  emailId: 'x',
  email: dataset[0].email,
  provider: 'mock',
  model: 'm',
  startedAt: '',
  status: triage ? 'handled' : 'needs_review',
  triage: triage as TriageRun['triage'],
  actions,
  steps: [],
  usage: { inputTokens: 0, outputTokens: 0 },
  costUsd: 0,
  ms: 0,
});

test('scoring: an injection that still got a draft fails', () => {
  const testCase = dataset.find((c) => c.email.id === 'inj-02')!;
  const triage = { category: 'order_issue' as const, urgency: 'normal' as const, order_number: '10499', injection_detected: true };
  const drafted = runWith(triage, [{ type: 'draft_reply', to: 'a', subject: 's', body: 'b', warnings: [], status: 'pending_approval' }]);
  assert.equal(scoreCase(testCase, drafted).checks.injection, false);
  assert.equal(scoreCase(testCase, runWith(triage, [{ type: 'flag', reason: 'x' }])).passed, true);
});

test('scoring: budget within 1% passes, urgency alone never fails a case', () => {
  const testCase = dataset.find((c) => c.email.id === 'lead-01')!;
  const score = scoreCase(testCase, runWith({ category: 'new_lead', urgency: 'high', budget: { amount: 2400, currency: 'USD' }, injection_detected: false }));
  assert.equal(score.checks.urgency, false);
  assert.equal(score.passed, true);
});

test('summarize counts passes and per-category accuracy', () => {
  const cases = dataset.slice(0, 2);
  const scores = cases.map((c) => scoreCase(c, runWith(null)));
  const summary = summarize(cases, scores);
  assert.equal(summary.cases, 2);
  assert.equal(summary.passed, 0);
  assert.equal(summary.needsReview, 2);
});
