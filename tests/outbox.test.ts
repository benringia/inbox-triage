import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { MockProvider } from '../src/llm/mock.ts';
import { createApp } from '../src/server/app.ts';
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
  return { url, post, claim, approve, state };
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
  assert.deepEqual(sendSettings({ SEND_SECRET: SEND, SEND_ONLY_TO: ' Me@Test.com ,b@x.com,' }), { secret: SEND, onlyTo: ['me@test.com', 'b@x.com'] });
});
