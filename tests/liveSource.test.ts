import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLiveSource, SignedOut } from '../dashboard/src/data/liveSource.ts';

const draft = { id: 'd1', runId: 'web-1', to: 'a@b.com', subject: 'Re', body: 'Hi', status: 'pending_approval', revision: 1, original: null };

const fake = (answers: Record<string, [number, unknown]>) => {
  const sent: { url: string; init: RequestInit }[] = [];
  let signedOut = 0;
  const source = createLiveSource(
    async (url, init) => {
      sent.push({ url: String(url), init: init ?? {} });
      const [status, body] = answers[String(url)] ?? [404, {}];
      return new Response(JSON.stringify(body), { status });
    },
    () => signedOut++,
  );
  return { source, sent, signedOut: () => signedOut };
};

test('every request carries the dashboard header, and a lost session is reported', async () => {
  const { source, sent, signedOut } = fake({ '/api/runs': [401, {}] });
  await assert.rejects(source.listRuns(), SignedOut);
  assert.equal(signedOut(), 1);
  assert.equal(new Headers(sent[0].init.headers).get('x-dashboard'), '1');
});

test('a decided draft stays known, with its new status', async () => {
  const answers: Record<string, [number, unknown]> = {
    '/api/drafts': [200, { drafts: [draft] }],
    '/api/drafts/d1/approve': [200, { draft: { ...draft, status: 'approved' } }],
  };
  const { source } = fake(answers);
  await source.listDrafts();
  assert.equal((await source.approve('d1', 1, false)).ok, true);
  answers['/api/drafts'] = [200, { drafts: [] }];
  assert.deepEqual((await source.listDrafts()).map((d) => d.status), ['approved']);
});

test('refusals keep the same names as the demo, and server trouble is an error', async () => {
  for (const [status, reason] of [[409, 'stale'], [422, 'confirm-warnings'], [404, 'not-found'], [400, 'empty']] as const) {
    const { source } = fake({ '/api/drafts/d1/reject': [status, {}] });
    assert.deepEqual(await source.reject('d1'), { ok: false, reason });
  }
  await assert.rejects(fake({ '/api/drafts/d1/reject': [502, {}] }).source.reject('d1'));
});

test('login says why it failed', async () => {
  for (const [status, result] of [[200, 'ok'], [401, 'wrong'], [429, 'locked'], [502, 'unavailable']] as const) {
    const { source, signedOut } = fake({ '/api/login': [status, {}] });
    assert.equal(await source.login('a@b.com', 'x'), result);
    assert.equal(signedOut(), 0);
  }
});

test('a database outage is not reported as a missing email', async () => {
  assert.equal(await fake({ '/api/runs/web-1': [404, {}] }).source.getRun('web-1'), null);
  await assert.rejects(fake({ '/api/runs/web-1': [502, {}] }).source.getRun('web-1'));
});

test('logout that the server did not accept is an error; an already lost session is not', async () => {
  await assert.rejects(fake({ '/api/logout': [502, {}] }).source.logout());
  await fake({ '/api/logout': [200, {}] }).source.logout();
  await fake({ '/api/logout': [401, {}] }).source.logout();
});

test('the outbox is read, and settling says whether it worked', async () => {
  const problem = { id: 'd1', to: 'a@b.com', subject: 'Re', problem: 'waiting' };
  const answers: Record<string, [number, unknown]> = {
    '/api/outbox': [200, { sending: true, replies: [problem] }],
    '/api/outbox/d1/cancel': [200, { ok: true }],
    '/api/outbox/d1/checked': [409, {}],
  };
  const { source, sent } = fake(answers);
  assert.deepEqual(await source.outbox(), { sending: true, replies: [problem] });
  assert.equal(await source.settle('d1', 'cancel'), true);
  assert.equal(await source.settle('d1', 'checked'), false);
  assert.deepEqual(sent.map((s) => s.init.method), ['GET', 'POST', 'POST']);
});

test('settling after the session ended reports signed out', async () => {
  const { source, signedOut } = fake({ '/api/outbox/d1/cancel': [401, {}] });
  await assert.rejects(source.settle('d1', 'cancel'), SignedOut);
  assert.equal(signedOut(), 1);
});
