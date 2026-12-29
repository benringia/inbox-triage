import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDemoSource } from '../dashboard/src/data/demoSource.ts';
import type { DemoData, Run } from '../dashboard/src/data/types.ts';

const run = (id: string, body: string | null): Run =>
  ({
    emailId: id,
    email: { id, from: { email: 'a@b.com' }, subject: 'Mugs', body: 'hi', receivedAt: '2026-12-29T10:00:00Z' },
    actions: body === null ? [] : [{ type: 'draft_reply', to: 'a@b.com', subject: 'Re: Mugs', body, warnings: [], status: 'pending_approval' }],
  }) as unknown as Run;

const data: DemoData = { runs: [run('a', 'Your discount is approved.'), run('b', 'Thanks.'), run('c', null)], scores: [] };

test('one pending draft per run that drafted a reply', async () => {
  const source = createDemoSource(data);
  assert.deepEqual((await source.listDrafts()).map((d) => [d.id, d.runId, d.revision]), [['a', 'a', 1], ['b', 'b', 1]]);
  assert.equal((await source.getRun('c'))?.emailId, 'c');
  assert.equal(await source.getRun('zzz'), null);
});

test('the demo follows the server rules', async () => {
  const source = createDemoSource(data);
  assert.deepEqual(await source.approve('a', 1, false), { ok: false, reason: 'confirm-warnings' });
  assert.equal((await source.edit('a', 1, { subject: 'Re: Mugs', body: 'We will confirm.' })).ok, true);
  assert.deepEqual(await source.approve('a', 1, true), { ok: false, reason: 'stale' });
  assert.equal((await source.approve('a', 2, false)).ok, true);
  assert.deepEqual(await source.reject('a'), { ok: false, reason: 'stale' });
  assert.deepEqual(await source.edit('b', 1, { subject: 'x', body: '  ' }), { ok: false, reason: 'empty' });
  assert.deepEqual(await source.reject('zzz'), { ok: false, reason: 'not-found' });
});

test('decisions do not leak into a new session', async () => {
  await createDemoSource(data).reject('b');
  assert.equal((await createDemoSource(data).listDrafts())[1].status, 'pending_approval');
});
