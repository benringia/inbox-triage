import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { MockProvider } from '../src/llm/mock.ts';
import { createApp } from '../src/server/app.ts';
import { createAuth } from '../src/server/auth.ts';
import { sendSettings } from '../src/server/outbox.ts';
import type { DraftRow, DraftStore, OutboxStore, SendState } from '../src/store/drafts.ts';

const SEND = 'send-secret-0123456789';
const APPROVAL = 'approval-secret-0123456';
const WEBHOOK = 'webhook-secret-01234567';
const NOW = new Date('2026-12-30T12:00:00Z');
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const row = (n: number, changes: Partial<DraftRow> = {}): DraftRow => ({
  id: uuid(n),
  run_id: `msg-${n}`,
  to_email: 'maya@cafe.com',
  subject: 'Re: Mugs',
  body: 'Thanks for getting in touch.',
  status: 'approved',
  revision: 1,
  created_at: ago(60),
  decided_at: ago(1),
  edited_at: null,
  send_state: 'queued',
  ...changes,
});

/** Behaves like the database: each change applies only if the row is still in the expected state. */
function memoryStore(rows: DraftRow[]): DraftStore & OutboxStore & { rows: DraftRow[] } {
  const find = (id: string) => rows.find((r) => r.id === id);
  return {
    rows,
    list: async () => rows.filter((r) => r.status === 'pending_approval').map((r) => ({ ...r })),
    get: async (id) => (find(id) ? { ...find(id)! } : null),
    update: async (id, revision, changes) => {
      const found = find(id);
      if (!found || found.status !== 'pending_approval' || (revision !== undefined && revision !== found.revision)) return null;
      Object.assign(found, changes);
      return { ...found };
    },
    listDecided: async () => rows.filter((r) => r.status !== 'pending_approval').map((r) => ({ ...r })),
    listSend: async (states: SendState[]) => rows.filter((r) => r.status === 'approved' && r.send_state && states.includes(r.send_state)).map((r) => ({ ...r })),
    move: async (id, from, changes) => {
      const found = find(id);
      if (!found?.send_state || !from.includes(found.send_state)) return null;
      Object.assign(found, changes);
      return { ...found };
    },
  };
}

async function start(t: TestContext, rows: DraftRow[], options: { sending?: boolean; onlyTo?: string[]; store?: DraftStore & OutboxStore } = {}) {
  const store = options.store ?? memoryStore(rows);
  const server = createApp({
    provider: new MockProvider(),
    secret: WEBHOOK,
    dailyCap: 5,
    dataDir: await mkdtemp(join(tmpdir(), 'ob-')),
    approvalSecret: APPROVAL,
    drafts: store,
    sending: options.sending === false ? undefined : { secret: SEND, onlyTo: options.onlyTo ?? [], store },
    dashboard: {
      auth: createAuth({ ownerEmail: 'o@b.com', signIn: async (email) => email }),
      runs: { list: async () => [], get: async () => null },
    },
    now: () => NOW,
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = async (path: string, body: unknown = {}, headers: Record<string, string> = { 'x-send-secret': SEND }) => {
    const res = await fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const claim = async () => (await post('/outbox/claim')).body.replies as { id: string; raw: string; threadId: string | null }[];
  const approve = (id: string) => post(`/drafts/${id}/approve`, { revision: 1 }, { 'x-approval-secret': APPROVAL });
  const state = (n: number) => rows[n]!.send_state;
  let cookie = '';
  /** A request from the logged-in dashboard: GET without a body, POST with one. */
  const owner = async (path: string, body?: unknown, headers: Record<string, string> = { 'x-dashboard': '1' }) => {
    const res = await fetch(url + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', cookie, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json(), setCookie: res.headers.get('set-cookie') };
  };
  const login = async () => {
    cookie = (await owner('/api/login', { email: 'o@b.com', password: 'right' })).setCookie!.split(';')[0]!;
  };
  return { url, post, claim, approve, state, owner, login };
}

const pending = (n: number) => row(n, { status: 'pending_approval', send_state: null, decided_at: null });
const decode = (raw: string) => Buffer.from(raw, 'base64url').toString('utf8');

test('approving queues the reply when sending is on', async (t) => {
  const rows = [pending(0)];
  const app = await start(t, rows);
  assert.equal((await app.approve(uuid(0))).status, 200);
  assert.equal(app.state(0), 'queued');
});

test('with sending off, approving queues nothing and there is no outbox', async (t) => {
  const rows = [pending(0)];
  const app = await start(t, rows, { sending: false });
  assert.equal((await app.approve(uuid(0))).status, 200);
  assert.equal(app.state(0), null);
  assert.equal((await app.post('/outbox/claim')).status, 404);
});

test('rejecting and editing never queue', async (t) => {
  const rows = [pending(0), pending(1)];
  const app = await start(t, rows);
  const headers = { 'x-approval-secret': APPROVAL };
  await app.post(`/drafts/${uuid(0)}/reject`, {}, headers);
  await app.post(`/drafts/${uuid(1)}/edit`, { revision: 1, body: 'New words.' }, headers);
  assert.deepEqual([app.state(0), app.state(1)], [null, null]);
});

test('the outbox needs the send secret and POST', async (t) => {
  const rows = [row(0)];
  const app = await start(t, rows);
  for (const secret of ['', WEBHOOK, APPROVAL]) {
    assert.equal((await app.post('/outbox/claim', {}, { 'x-send-secret': secret })).status, 401);
  }
  assert.equal((await fetch(`${app.url}/outbox/claim`, { headers: { 'x-send-secret': SEND } })).status, 405);
  assert.equal(app.state(0), 'queued');
});

test('a reply is handed out once, also when two ask at once', async (t) => {
  const rows = [row(0)];
  const app = await start(t, rows);
  const both = await Promise.all([app.claim(), app.claim()]);
  assert.equal(both.flat().length, 1);
  assert.deepEqual(await app.claim(), []);
  assert.equal(app.state(0), 'sending');
  assert.equal(rows[0]!.send_claimed_at, NOW.toISOString());
});

test('at most five per claim, and nothing that was never queued', async (t) => {
  const rows = [row(0, { send_state: null }), ...[1, 2, 3, 4, 5, 6].map((n) => row(n))];
  const app = await start(t, rows);
  assert.equal((await app.claim()).length, 5);
  assert.equal(app.state(0), null);
});

test('a reply queued over a day ago is not sent', async (t) => {
  const rows = [row(0, { decided_at: ago(24 * 60 + 1) })];
  const app = await start(t, rows);
  assert.deepEqual(await app.claim(), []);
  assert.equal(app.state(0), 'failed');
});

test('with a send-only list, other addresses are not sent to', async (t) => {
  const rows = [row(0), row(1, { to_email: 'ME@test.com' })];
  const app = await start(t, rows, { onlyTo: ['me@test.com'] });
  assert.deepEqual((await app.claim()).map((r) => r.id), [uuid(1)]);
  assert.equal(app.state(0), 'failed');
});

test('a reply that cannot be written does not stop the others', async (t) => {
  const rows = [row(0, { to_email: 'a@x.com, b@y.com' }), row(1)];
  const app = await start(t, rows);
  assert.deepEqual((await app.claim()).map((r) => r.id), [uuid(1)]);
  assert.equal(app.state(0), 'failed');
});

test('a Gmail reply carries its thread; a contact form reply does not', async (t) => {
  const email = { from: {}, subject: 'Mugs', body: 'Hi', gmailThreadId: 't1', messageIdHeader: '<abc@mail.example>' };
  const rows = [row(0, { runs: { category: null, review_reason: null, email } }), row(1)];
  const app = await start(t, rows);
  const [gmail, form] = await app.claim();
  assert.equal(gmail!.threadId, 't1');
  assert.match(decode(gmail!.raw), /In-Reply-To: <abc@mail\.example>/);
  assert.match(decode(gmail!.raw), /To: maya@cafe\.com/);
  assert.equal(form!.threadId, null);
  assert.doesNotMatch(decode(form!.raw), /In-Reply-To/);
});

test('a result is recorded and the state never goes backwards', async (t) => {
  const cases: [SendState, boolean, number, SendState][] = [
    ['sending', true, 200, 'sent'],
    ['sending', false, 200, 'failed'],
    ['checked', true, 200, 'sent'],
    ['checked', false, 409, 'checked'],
    ['sent', false, 409, 'sent'],
    ['cancelled', true, 409, 'cancelled'],
    ['queued', true, 409, 'queued'],
  ];
  const rows = cases.map(([from], n) => row(n, { send_state: from }));
  const app = await start(t, rows);
  for (const [n, [from, sent, status, after]] of cases.entries()) {
    assert.equal((await app.post(`/outbox/${uuid(n)}/result`, { sent })).status, status, `${from} ${sent}`);
    assert.equal(app.state(n), after, `${from} ${sent}`);
  }
  assert.equal((await app.post(`/outbox/${uuid(0)}/result`, { sent: 'yes' })).status, 400);
});

test('a database failure is 502', async (t) => {
  t.mock.method(console, 'error', () => {});
  const down = () => Promise.reject(new Error('down'));
  const store = { ...memoryStore([]), listSend: down, move: down };
  const app = await start(t, [], { store });
  assert.equal((await app.post('/outbox/claim')).status, 502);
  assert.equal((await app.post(`/outbox/${uuid(0)}/result`, { sent: true })).status, 502);
});

test('sending needs its own secret of 16 characters or more', () => {
  const others = { WEBHOOK_SECRET: WEBHOOK, APPROVAL_SECRET: APPROVAL };
  assert.equal(sendSettings(others), undefined);
  for (const SEND_SECRET of ['x'.repeat(15), WEBHOOK, APPROVAL]) {
    assert.throws(() => sendSettings({ ...others, SEND_SECRET }), Error, SEND_SECRET);
  }
  assert.deepEqual(sendSettings({ ...others, SEND_SECRET: SEND }), { secret: SEND, onlyTo: [] });
  for (const SEND_ONLY_TO of [',', '  ', ' , ']) {
    assert.throws(() => sendSettings({ ...others, SEND_SECRET: SEND, SEND_ONLY_TO }), Error, `"${SEND_ONLY_TO}"`);
  }
  assert.deepEqual(sendSettings({ SEND_SECRET: SEND, SEND_ONLY_TO: ' Me@Test.com ,b@x.com,' }), { secret: SEND, onlyTo: ['me@test.com', 'b@x.com'] });
});

test('the owner routes need the login and the dashboard header', async (t) => {
  const rows = [row(0, { send_state: 'failed' })];
  const app = await start(t, rows);
  assert.equal((await app.owner('/api/outbox')).status, 401);
  await app.login();
  assert.equal((await app.owner('/api/outbox', undefined, {})).status, 403);
  assert.equal((await app.owner(`/api/outbox/${uuid(0)}/checked`, {}, {})).status, 403);
  assert.equal(app.state(0), 'failed');
});

test('with sending off the list is empty and says so', async (t) => {
  const app = await start(t, [row(0, { send_state: 'failed' })], { sending: false });
  await app.login();
  assert.deepEqual((await app.owner('/api/outbox')).body, { sending: false, replies: [] });
});

test('only replies that are stuck or failed are listed', async (t) => {
  const rows = [
    row(0, { decided_at: ago(9) }),
    row(1, { decided_at: ago(11) }),
    row(2, { send_state: 'sending', send_claimed_at: ago(11) }),
    row(3, { send_state: 'failed' }),
    row(4, { send_state: 'sending', send_claimed_at: ago(1) }),
    row(5, { send_state: 'sent' }),
    row(6, { send_state: 'checked' }),
    row(7, { send_state: 'cancelled' }),
    row(8, { decided_at: ago(25 * 60) }),
  ];
  const app = await start(t, rows);
  await app.login();
  const { body } = await app.owner('/api/outbox');
  assert.equal(body.sending, true);
  assert.deepEqual(
    body.replies.map((r: { id: string; problem: string }) => [r.id, r.problem]),
    [[uuid(1), 'waiting'], [uuid(2), 'unconfirmed'], [uuid(3), 'unconfirmed'], [uuid(8), 'unconfirmed']],
  );
  assert.deepEqual(body.replies[0], { id: uuid(1), to: 'maya@cafe.com', subject: 'Re: Mugs', problem: 'waiting' });
  assert.equal(app.state(8), 'failed');
});

test('the owner can cancel a waiting reply and settle a stuck one, and nothing else', async (t) => {
  const rows = [
    row(0),
    row(1, { send_state: 'failed' }),
    row(2, { send_state: 'sending', send_claimed_at: ago(11) }),
    row(3, { send_state: 'sending', send_claimed_at: ago(1) }),
  ];
  const app = await start(t, rows);
  await app.login();
  const act = async (n: number, action: string) => (await app.owner(`/api/outbox/${uuid(n)}/${action}`, {})).status;
  assert.equal(await act(3, 'checked'), 409);
  assert.equal(await act(3, 'cancel'), 409);
  assert.equal(await act(0, 'checked'), 409);
  assert.equal(await act(0, 'cancel'), 200);
  assert.equal(await act(1, 'checked'), 200);
  assert.equal(await act(2, 'checked'), 200);
  assert.deepEqual([0, 1, 2, 3].map(app.state), ['cancelled', 'checked', 'checked', 'sending']);
});

test('a draft says whether it came from the contact form', async (t) => {
  const app = await start(t, [pending(0), { ...pending(1), run_id: 'web-1' }]);
  await app.login();
  const { body } = await app.owner('/api/drafts');
  assert.deepEqual(body.drafts.map((d: { fromForm: boolean }) => d.fromForm), [false, true]);
});

test('the history lists approved and rejected replies with what happened to them', async (t) => {
  const rows = [
    row(0, { send_state: 'sent', sent_at: ago(1) }),
    row(1, { status: 'rejected', send_state: null }),
    row(2, { status: 'pending_approval', send_state: null }),
  ];
  const app = await start(t, rows);
  assert.equal((await app.owner('/api/history')).status, 401);
  await app.login();
  const { body } = await app.owner('/api/history');
  assert.deepEqual(
    body.drafts.map((d: { id: string; status: string; sendState: string | null }) => [d.id, d.status, d.sendState]),
    [[uuid(0), 'approved', 'sent'], [uuid(1), 'rejected', null]],
  );
  assert.equal(body.drafts[0].sentAt, ago(1));
  assert.ok(body.drafts[0].decidedAt);
});
