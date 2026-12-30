import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDemoSource } from '../dashboard/src/data/demoSource.ts';
import { flightFrames } from '../dashboard/src/data/flight.ts';
import { inProgress, sendStatus } from '../dashboard/src/data/history.ts';
import { createLiveSource } from '../dashboard/src/data/liveSource.ts';
import type { DemoData, Draft, Run } from '../dashboard/src/data/types.ts';

const draft = (changes: Partial<Draft> = {}): Draft => ({ id: 'a', runId: 'a', to: 'a@b.com', subject: 's', body: 'b', status: 'approved', revision: 1, ...changes });

test('a reply is only called sent when the server says Gmail took it', () => {
  assert.equal(sendStatus(draft({ sendState: 'sent' }), true).text, 'Sent');
  for (const sendState of ['queued', 'sending', 'failed', 'checked', 'cancelled', null] as const) {
    assert.doesNotMatch(sendStatus(draft({ sendState }), true).text, /^Sent$/, String(sendState));
  }
  assert.equal(sendStatus(draft({ sendState: 'queued' }), true).text, 'Waiting to send');
  assert.equal(sendStatus(draft({ sendState: 'sending' }), true).text, 'Sending');
  assert.equal(sendStatus(draft({ sendState: 'failed' }), true).text, 'May not have been sent');
  assert.equal(sendStatus(draft({ sendState: 'cancelled' }), true).text, 'Cancelled');
  assert.equal(sendStatus(draft({ sendState: null }), true).text, 'Approved, not sent');
  assert.equal(sendStatus(draft(), false).text, 'Practice: not sent');
});

test('only queued and sending replies are in progress', () => {
  assert.deepEqual((['queued', 'sending', 'sent', 'failed', null] as const).map((sendState) => inProgress(draft({ sendState }))), [true, true, false, false, false]);
});

const run = (id: string) =>
  ({
    emailId: id,
    email: { id, from: { email: 'a@b.com' }, subject: 'Mugs', body: 'hi', receivedAt: '2026-12-29T10:00:00Z' },
    actions: [{ type: 'draft_reply', to: 'a@b.com', subject: 'Re: Mugs', body: 'Thanks.', warnings: [], status: 'pending_approval' }],
  }) as unknown as Run;

test('the demo history holds what was decided, newest first', async () => {
  const source = createDemoSource({ runs: [run('a'), run('b'), run('c')], scores: [] } as DemoData);
  assert.deepEqual(await source.listHistory(), []);
  await source.approve('a', 1, false);
  await source.reject('b');
  assert.deepEqual((await source.listHistory()).map((d) => [d.id, d.status]), [['b', 'rejected'], ['a', 'approved']]);
});

test('the live history comes from the server', async () => {
  const urls: string[] = [];
  const source = createLiveSource(async (url) => {
    urls.push(String(url));
    return new Response(JSON.stringify({ drafts: [{ ...draft({ sendState: 'sent' }), original: null }] }));
  }, () => {});
  assert.deepEqual((await source.listHistory()).map((d) => d.sendState), ['sent']);
  assert.deepEqual(urls, ['/api/history']);
});

test('a flight starts on the card and ends small on the tab', () => {
  const frames = flightFrames({ left: 100, top: 400, width: 600, height: 200 }, { left: 10, top: 50, width: 40, height: 20 });
  assert.equal(frames[0]!.transform, 'translate(400px, 500px) scale(1) rotate(0deg)');
  assert.match(String(frames.at(-1)!.transform), /^translate\(30px, 60px\) scale\(0\.\d+\)/);
  assert.equal(frames.at(-1)!.opacity, 0);
});
