import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { MockProvider } from '../src/llm/mock.ts';
import { createApp } from '../src/server/app.ts';
import { createDraftStore, type DraftRow, type DraftStore } from '../src/store/drafts.ts';

const APPROVAL = 'approval-secret-0123456';
const WEBHOOK = 'webhook-secret-01234567';
const ID = '11111111-1111-4111-8111-111111111111';

const draft = (changes: Partial<DraftRow> = {}): DraftRow => ({
  id: ID,
  to_email: 'a@b.com',
  subject: 'Re: Mugs',
  body: 'Thanks for getting in touch.',
  status: 'pending_approval',
  revision: 1,
  created_at: '2026-12-29T10:00:00Z',
  edited_at: null,
  ...changes,
});

/** Behaves like the database: updates only a pending draft at the named revision. */
function memoryStore(row: DraftRow): DraftStore & { row: DraftRow } {
  const store = {
    row,
    listDecided: async () => [],
    list: async () => (store.row.status === 'pending_approval' ? [store.row] : []),
    get: async (id: string) => (id === store.row.id ? { ...store.row } : null),
    update: async (id: string, revision: number | undefined, changes: Partial<DraftRow>) => {
      const stale = revision !== undefined && revision !== store.row.revision;
      if (id !== store.row.id || store.row.status !== 'pending_approval' || stale) return null;
      const edited = changes.body !== undefined || changes.subject !== undefined;
      store.row = { ...store.row, ...changes, revision: store.row.revision + (edited ? 1 : 0) };
      return { ...store.row };
    },
  };
  return store;
}

async function start(t: TestContext, options: { row?: DraftRow; drafts?: DraftStore | null; approvalSecret?: string | null } = {}) {
  const store = memoryStore(options.row ?? draft());
  const server = createApp({
    provider: new MockProvider(),
    secret: WEBHOOK,
    dailyCap: 5,
    dataDir: await mkdtemp(join(tmpdir(), 'dr-')),
    approvalSecret: options.approvalSecret === null ? undefined : (options.approvalSecret ?? APPROVAL),
    drafts: options.drafts === null ? undefined : (options.drafts ?? store),
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (path: string, body?: unknown, secret = APPROVAL) => {
    const res = await fetch(url + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', 'x-approval-secret': secret },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  return { call, store };
}

test('the queue needs the approval secret, not the webhook one', async (t) => {
  const { call, store } = await start(t);
  for (const secret of ['', 'wrong', WEBHOOK]) {
    assert.equal((await call('/drafts', undefined, secret)).status, 401);
    assert.equal((await call(`/drafts/${ID}/approve`, { revision: 1 }, secret)).status, 401);
  }
  assert.equal(store.row.status, 'pending_approval');
});

test('without an approval secret the routes do not exist; without a database they say so', async (t) => {
  assert.equal((await (await start(t, { approvalSecret: null })).call('/drafts')).status, 404);
  assert.equal((await (await start(t, { drafts: null })).call('/drafts')).status, 503);
});

test('lists pending drafts with their warnings', async (t) => {
  const { call } = await start(t, { row: draft({ body: 'Your discount is approved.' }) });
  const { status, body } = await call('/drafts');
  assert.equal(status, 200);
  assert.equal(body.drafts[0].to, 'a@b.com');
  assert.equal(body.drafts[0].revision, 1);
  assert.deepEqual(body.drafts[0].warnings, ['mentions a discount', 'mentions an approval']);
});

test('a draft is approved once', async (t) => {
  const { call, store } = await start(t);
  assert.equal((await call(`/drafts/${ID}/approve`, { revision: 1 })).status, 200);
  assert.equal(store.row.status, 'approved');
  assert.equal((await call(`/drafts/${ID}/approve`, { revision: 1 })).status, 409);
  assert.equal((await call(`/drafts/${ID}/reject`, {})).status, 409);
  assert.equal((await call(`/drafts/${ID}/edit`, { revision: 1, body: 'x' })).status, 409);
});

test('reject records the decision', async (t) => {
  const { call, store } = await start(t);
  assert.equal((await call(`/drafts/${ID}/reject`, {})).status, 200);
  assert.equal(store.row.status, 'rejected');
});

test('a draft with warnings needs them confirmed, including ones in the subject', async (t) => {
  const { call, store } = await start(t, { row: draft({ subject: 'Your refund' }) });
  const refused = await call(`/drafts/${ID}/approve`, { revision: 1 });
  assert.equal(refused.status, 422);
  assert.deepEqual(refused.body.warnings, ['mentions a refund']);
  assert.equal(store.row.status, 'pending_approval');
  assert.equal((await call(`/drafts/${ID}/approve`, { revision: 1, confirmWarnings: true })).status, 200);
});

test('an edit stays pending, rechecks warnings and blocks approval of the old text', async (t) => {
  const { call, store } = await start(t);
  const edited = await call(`/drafts/${ID}/edit`, { revision: 1, body: 'We offer a 10% discount.', to: 'evil@x.com' });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.draft.revision, 2);
  assert.deepEqual(edited.body.draft.warnings, ['mentions a discount', 'mentions a percentage']);
  assert.equal(store.row.status, 'pending_approval');
  assert.equal(store.row.to_email, 'a@b.com');
  assert.deepEqual(store.row.warnings, ['mentions a discount', 'mentions a percentage']);
  assert.equal((await call(`/drafts/${ID}/approve`, { revision: 1, confirmWarnings: true })).status, 409);
  assert.equal((await call(`/drafts/${ID}/edit`, { revision: 1, body: 'late' })).status, 409);
});

test('bad requests change nothing', async (t) => {
  const { call, store } = await start(t);
  const bad: [string, unknown, number][] = [
    [`/drafts/${ID}/approve`, {}, 400],
    [`/drafts/${ID}/approve`, { revision: '1' }, 400],
    [`/drafts/${ID}/edit`, { revision: 1 }, 400],
    [`/drafts/${ID}/edit`, { revision: 1, body: '  ' }, 400],
    [`/drafts/${ID}/edit`, { revision: 1, subject: '  ' }, 400],
    [`/drafts/${ID}/edit`, { revision: 1, body: 'a\u0000b' }, 400],
    [`/drafts/${ID}/edit`, { revision: 1, subject: 'a\nBcc: x@y.com' }, 400],
    ['/drafts/1&status=eq.approved/approve', { revision: 1 }, 404],
    ['/drafts/22222222-2222-4222-8222-222222222222/approve', { revision: 1 }, 404],
    [`/drafts/${ID}/send`, {}, 404],
  ];
  for (const [path, body, status] of bad) assert.equal((await call(path, body)).status, status, `${path} ${JSON.stringify(body)}`);
  assert.equal((await call('/drafts', {})).status, 405);
  assert.deepEqual(store.row, draft());
});

test('a database failure is 502 and does not leak details', async (t) => {
  t.mock.method(console, 'error', () => {});
  const down = async () => {
    throw new Error('Supabase HTTP 500: internal detail');
  };
  const { call } = await start(t, { drafts: { list: down, listDecided: down, get: down, update: down } });
  const res = await call('/drafts');
  assert.equal(res.status, 502);
  assert.doesNotMatch(JSON.stringify(res.body), /internal detail/);
});

test('the store only updates a pending draft at the expected revision', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('[]'));
  const store = createDraftStore('https://abc.supabase.co', 'sb_secret_test');
  assert.equal(await store.update(ID, 3, { status: 'approved' }), null);
  const [url, init] = fetchMock.mock.calls[0].arguments;
  assert.equal(url, `https://abc.supabase.co/rest/v1/drafts?id=eq.${ID}&status=eq.pending_approval&revision=eq.3`);
  assert.equal(init?.method, 'PATCH');
  const headers = init?.headers as Record<string, string>;
  assert.equal(headers.apikey, 'sb_secret_test');
  assert.equal(headers.prefer, 'return=representation');
});

test('the longest reply subject can be sent back unchanged', async (t) => {
  const { call } = await start(t);
  assert.equal((await call(`/drafts/${ID}/edit`, { revision: 1, subject: `Re: ${'x'.repeat(300)}` })).status, 200);
});

test('the store lists and moves replies by their send state', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('[]'));
  const store = createDraftStore('https://x.supabase.co', 'sb_secret_k');
  await store.listSend(['queued', 'sending']);
  assert.match(String(fetchMock.mock.calls[0].arguments[0]), /status=eq\.approved&send_state=in\.\(queued,sending\)&.*order=decided_at\.asc&limit=100$/);
  assert.equal(await store.move(ID, ['queued'], { send_state: 'sending' }), null);
  const [url, init] = fetchMock.mock.calls[1].arguments as [string, RequestInit];
  assert.ok(url.endsWith(`id=eq.${ID}&send_state=in.(queued)`), url);
  assert.equal(init.method, 'PATCH');
  assert.equal((init.headers as Record<string, string>).prefer, 'return=representation');
});

test('the approval queue does not ask for the sending columns', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('[]'));
  const store = createDraftStore('https://x.supabase.co', 'sb_secret_k');
  await store.list();
  await store.get(ID);
  for (const call of fetchMock.mock.calls) assert.doesNotMatch(String(call.arguments[0]), /send_|sent_at|decided_at/);
});

test('the store lists decided replies, newest first, asking for send columns only when sending', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('[]'));
  const store = createDraftStore('https://x.supabase.co', 'sb_secret_k');
  await store.listDecided(false);
  await store.listDecided(true);
  const [off, on] = fetchMock.mock.calls.map((call) => String(call.arguments[0]));
  assert.match(off!, /status=in\.\(approved,rejected\)&.*decided_at.*order=decided_at\.desc&limit=100$/);
  assert.doesNotMatch(off!, /send_state|sent_at/);
  assert.match(on!, /send_state.*sent_at|sent_at.*send_state/);
});
