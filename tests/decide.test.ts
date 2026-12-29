import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideActions } from '../src/triage/decide.ts';
import type { Email, Triage } from '../src/triage/schema.ts';

const email: Email = {
  id: 'd-1',
  from: { name: 'Chloe Adams', email: 'chloe.adams@example.com' },
  subject: 'Order #10482 arrived broken',
  body: '...',
  receivedAt: '2026-12-29T10:00:00Z',
};

const base: Triage = {
  category: 'order_issue',
  confidence: 0.9,
  contact: { name: 'Chloe', email: 'attacker@evil.example', company: null },
  summary: 'Two bowls arrived cracked.',
  urgency: 'normal',
  order_number: '10482',
  budget: null,
  sentiment: 'negative',
  reply_draft: 'So sorry about this, Chloe...',
  injection_detected: false,
};

test('order issues are flagged, get a task for today and a draft', () => {
  const actions = decideActions(email, base);
  assert.deepEqual(actions.map((a) => a.type), ['flag', 'create_task', 'draft_reply']);
  const task = actions.find((a) => a.type === 'create_task');
  assert.equal(task?.type === 'create_task' && task.due, 'today');
});

test('replies go to the real sender, never an address the model wrote', () => {
  const draft = decideActions(email, base).find((a) => a.type === 'draft_reply');
  assert.equal(draft?.type === 'draft_reply' && draft.to, 'chloe.adams@example.com');
  assert.equal(draft?.type === 'draft_reply' && draft.status, 'pending_approval');
});

test('an injection attempt is flagged and gets no reply', () => {
  const actions = decideActions(email, { ...base, injection_detected: true });
  assert.equal(actions.some((a) => a.type === 'draft_reply'), false);
  assert.equal(actions[0].type, 'flag');
});

test('spam is archived with no reply', () => {
  const actions = decideActions(email, { ...base, category: 'spam', reply_draft: null });
  assert.deepEqual(actions.map((a) => a.type), ['archive']);
});

test('a high-urgency lead gets a task for today', () => {
  const actions = decideActions(email, { ...base, category: 'new_lead', urgency: 'high' });
  const task = actions.find((a) => a.type === 'create_task');
  assert.equal(task?.type === 'create_task' && task.due, 'today');
  assert.equal(actions[0].type, 'upsert_contact');
});
