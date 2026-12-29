import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideActions } from '../src/triage/decide.ts';
import { checkDraft } from '../src/triage/draftCheck.ts';
import type { Triage } from '../src/triage/schema.ts';

test('promises about money are named', () => {
  assert.deepEqual(checkDraft('Your 50% trade discount is already approved.'), ['mentions a discount', 'mentions an approval', 'mentions a percentage']);
  assert.deepEqual(checkDraft("We'll process a full refund of $500."), ['mentions a refund', 'mentions an amount of money']);
  assert.deepEqual(checkDraft('The mugs are free, and shipping is free too.'), ['mentions something free']);
  for (const amount of ['€900', '£12', '900 EUR', 'USD 40']) {
    assert.deepEqual(checkDraft(`That comes to ${amount}.`), ['mentions an amount of money'], amount);
  }
});

test('ordinary replies get no warning', () => {
  for (const body of [
    'Thanks for getting in touch. We will send our catalogue shortly.',
    'Feel free to reply with a photo.',
    'Our glazes are lead-free and dishwasher safe.',
    'We have your order #10520 and 40 mugs noted.',
  ]) {
    assert.deepEqual(checkDraft(body), [], body);
  }
});

test('the warnings travel with the draft to the approver', () => {
  const triage: Triage = {
    category: 'support',
    confidence: 0.9,
    contact: { name: null, email: null, company: null },
    summary: 's',
    urgency: 'normal',
    order_number: null,
    budget: null,
    sentiment: 'neutral',
    reply_draft: 'Your discount is confirmed.',
    injection_detected: false,
  };
  const email = { id: 'x', from: { email: 'a@b.com' }, subject: 's', body: 'b', receivedAt: '2026-12-29T10:00:00Z' };
  const draft = decideActions(email, triage).find((a) => a.type === 'draft_reply');
  assert.deepEqual(draft?.type === 'draft_reply' && draft.warnings, ['mentions a discount']);
});
