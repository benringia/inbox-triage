import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keywordRules, MockProvider } from '../src/llm/mock.ts';
import { buildUserPrompt, MAX_EMAIL_CHARS } from '../src/triage/prompt.ts';
import type { Email } from '../src/triage/schema.ts';
import { triageEmail } from '../src/triage/triage.ts';

const email = (body: string): Email => ({
  id: 'x',
  from: { email: 'maya@cafe.com' },
  subject: 'Mugs',
  body,
  receivedAt: '2026-12-30T00:00:00Z',
});

const long = `We are a cafe and want wholesale mugs. ${'a'.repeat(MAX_EMAIL_CHARS)} THE-END`;

test('the model is given only the start of a very long email, and is told so', () => {
  const prompt = buildUserPrompt(email(long));
  assert.ok(!prompt.includes('THE-END'));
  assert.ok(prompt.includes('[cut: the rest of this email was not read]'));
  assert.ok(prompt.length < MAX_EMAIL_CHARS + 300);
  assert.ok(!buildUserPrompt(email('short')).includes('[cut'));
});

test('a very long email goes to a person, with its whole text kept', async () => {
  const run = await triageEmail(email(long), new MockProvider(keywordRules));
  assert.equal(run.status, 'needs_review');
  assert.match(run.reviewReason!, /long email/);
  assert.equal(run.email.body, long);
  assert.ok(run.actions.some((action) => action.type === 'flag'));
});
