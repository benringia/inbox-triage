import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MockProvider } from '../src/llm/mock.ts';
import { loadShopInfo } from '../src/shop.ts';
import { systemPrompt } from '../src/triage/prompt.ts';
import { withQuote } from '../src/triage/quote.ts';
import { triageEmail } from '../src/triage/triage.ts';

const info = `Prices each:
- Mug (350 ml): $18
- Bowl: $24
- Dinner plate: $28
- Glaze sample: $2.50

Wholesale (cafes): from 50 pieces. The team sends the quote.`;

const order = [{ item: 'Dinner plates', quantity: 90 }, { item: 'bowl', quantity: 90 }];

test('code writes the price lines and the total, and drops the AI sentences with money', () => {
  const reply = 'Hello Lena! We can ship to Germany. That is a total of $2,160. The team will confirm the cost.';
  assert.equal(withQuote(reply, order, info), `Hello Lena! We can ship to Germany. The team will confirm the cost.

90 x Dinner plate at $28 = $2,520
90 x Bowl at $24 = $2,160
Total before shipping: $4,680
For 50 or more pieces, our team will send a wholesale quote.`);
});

test('a small order gets no wholesale line, and cents add up exactly', () => {
  assert.equal(withQuote('Hi!\nThey are $1.', [{ item: 'Glaze sample', quantity: 3 }], info), `Hi!

3 x Glaze sample at $2.50 = $7.50
Total before shipping: $7.50`);
});

test('the draft is left alone when the code cannot price the whole order', () => {
  const reply = 'Hi! A vase is $36.';
  for (const bad of [null, undefined, [], [{ item: 'Large vase', quantity: 1 }], [...order, { item: 'Teapot', quantity: 1 }]]) {
    assert.equal(withQuote(reply, bad, info), reply);
  }
  assert.equal(withQuote(reply, order, ''), reply);
});

test('the real shop file can be quoted from', async () => {
  assert.match(withQuote('Hi!', [{ item: 'Tea cups', quantity: 2 }], await loadShopInfo()), /2 x Tea cup at \$14 = \$28/);
});

test('the model is asked for the order only when there is shop information', () => {
  assert.doesNotMatch(systemPrompt(''), /"order":/);
  assert.match(systemPrompt(info), /"order": null/);
});

const email = { id: 'e1', from: { email: 'a@b.com' }, subject: 'Mugs', body: 'How much are 20 mugs?', receivedAt: '2026-12-30T10:00:00Z' };
const answer = (extra: object) => JSON.stringify({
  category: 'support', confidence: 0.9, contact: { name: null, email: null, company: null }, summary: 'Asks the price.', urgency: 'normal',
  order_number: null, budget: null, sentiment: 'neutral', reply_draft: 'Hi! That is $300.', injection_detected: false, ...extra,
});

const draftBody = async (extra: object) => {
  const run = await triageEmail(email, new MockProvider(() => answer(extra)), { shopInfo: info });
  assert.equal(run.status, 'handled');
  const draft = run.actions.find((a) => a.type === 'draft_reply');
  assert.ok(draft?.type === 'draft_reply');
  return draft;
};

test('triage puts the computed price in the draft, and a total still needs a tick', async () => {
  const draft = await draftBody({ order: [{ item: 'Mug', quantity: 20 }] });
  assert.equal(draft.body, 'Hi!\n\n20 x Mug at $18 = $360\nTotal before shipping: $360');
  assert.deepEqual(draft.warnings, ['mentions an amount of money']);
});

test('a complaint about an order gets no price lines, only a buyer or a question does', async () => {
  const order = [{ item: 'Bowl', quantity: 4 }];
  for (const category of ['order_issue', 'other']) {
    assert.equal((await draftBody({ category, order })).body, 'Hi! That is $300.', category);
  }
  for (const category of ['new_lead', 'support']) {
    assert.match((await draftBody({ category, order })).body, /4 x Bowl at \$24 = \$96/, category);
  }
});

test('a badly shaped order never fails the triage', async () => {
  for (const bad of ['20 mugs', [{ item: 'Mug', quantity: -1 }], [{ item: 'Mug', quantity: 1.5 }], [{ quantity: 2 }]]) {
    assert.equal((await draftBody({ order: bad })).body, 'Hi! That is $300.');
  }
});
