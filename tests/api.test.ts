import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { MockProvider } from '../src/llm/mock.ts';
import { createApp } from '../src/server/app.ts';
import { createAuth } from '../src/server/auth.ts';
import type { DraftRow, DraftStore } from '../src/store/drafts.ts';
import type { RunStore } from '../src/store/runs.ts';
import type { TriageRun } from '../src/triage/triage.ts';

const ID = '11111111-1111-4111-8111-111111111111';
const row: DraftRow = {
  id: ID,
  run_id: 'web-1',
  to_email: 'a@b.com',
  subject: 'Re: Mugs',
  body: 'Thanks.',
  status: 'pending_approval',
  revision: 1,
  created_at: '2026-12-29T10:00:00Z',
  edited_at: null,
};
const run = { emailId: 'web-1' } as TriageRun;

async function start(t: TestContext, configured = true) {
  const drafts: DraftStore = {
    listDecided: async () => [],
    list: async () => [row],
    get: async (id) => (id === ID ? row : null),
    update: async (_, __, changes) => ({ ...row, ...changes }),
  };
  const runs: RunStore = { list: async () => [run], get: async (id) => (id === 'web-1' ? run : null) };
  const auth = createAuth({ ownerEmail: 'o@b.com', signIn: async (email, password) => (password === 'right' ? email : null) });
  const server = createApp({
    provider: new MockProvider(),
    secret: 'webhook-secret-01234567',
    dailyCap: 5,
    dataDir: await mkdtemp(join(tmpdir(), 'api-')),
    drafts,
    dashboard: configured ? { auth, runs } : undefined,
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  let cookie = '';
  const call = async (path: string, body?: unknown, headers: Record<string, string> = { 'x-dashboard': '1' }) => {
    const res = await fetch(url + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', cookie, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json(), setCookie: res.headers.get('set-cookie') ?? '' };
  };
  const login = async () => {
    const res = await call('/api/login', { email: 'o@b.com', password: 'right' });
    cookie = res.setCookie.split(';')[0];
    return res;
  };
  return { call, login };
}

test('without the settings there is no /api', async (t) => {
  const { call } = await start(t, false);
  assert.equal((await call('/api/runs')).status, 404);
});

test('nothing is readable or changeable before login', async (t) => {
  const { call } = await start(t);
  for (const path of ['/api/session', '/api/runs', '/api/runs/web-1', '/api/drafts']) {
    assert.equal((await call(path)).status, 401, path);
  }
  assert.equal((await call(`/api/drafts/${ID}/approve`, { revision: 1 })).status, 401);
});

test('a request without the dashboard header is refused, even to log in', async (t) => {
  const { call, login } = await start(t);
  assert.equal((await call('/api/login', { email: 'o@b.com', password: 'right' }, {})).status, 403);
  await login();
  assert.equal((await call(`/api/drafts/${ID}/approve`, { revision: 1 }, {})).status, 403);
});

test('login sets a locked-down cookie that opens the data', async (t) => {
  const { call, login } = await start(t);
  assert.equal((await call('/api/login', { email: 'o@b.com', password: 'no' })).status, 401);
  const res = await login();
  assert.equal(res.status, 200);
  for (const flag of [/HttpOnly/, /SameSite=Strict/, /Secure/, /Path=\/api/, /Max-Age=28800/]) assert.match(res.setCookie, flag);
  assert.equal((await call('/api/session')).status, 200);
  assert.deepEqual((await call('/api/runs')).body, { runs: [run] });
  assert.deepEqual((await call('/api/runs/web-1')).body, { run });
  assert.equal((await call('/api/runs/nope')).status, 404);
  assert.equal((await call('/api/runs/a%26select=x')).status, 404);
  assert.equal((await call('/api/drafts')).body.drafts[0].runId, 'web-1');
  assert.equal((await call(`/api/drafts/${ID}/approve`, { revision: 1 })).body.draft.status, 'approved');
});

test('logout ends the session', async (t) => {
  const { call, login } = await start(t);
  await login();
  assert.equal((await call('/api/logout', {})).status, 200);
  assert.equal((await call('/api/runs')).status, 401);
});
