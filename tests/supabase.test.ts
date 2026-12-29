import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { MockProvider } from '../src/llm/mock.ts';
import { createApp } from '../src/server/app.ts';
import { createSaver, saverFromEnv } from '../src/store/supabase.ts';
import { syncRuns } from '../src/store/sync.ts';
import { heldRun, type TriageRun } from '../src/triage/triage.ts';

const env = { SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_test' };
const makeRun = (id: string) =>
  heldRun({ id, from: { email: 'a@b.com' }, subject: 's', body: 'b', receivedAt: '2026-12-29T10:00:00Z' }, new MockProvider(), 'x');

test('a run is sent to save_run with the key in the apikey header only', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('true'));
  const run = makeRun('r-1');
  assert.equal(await createSaver(`${env.SUPABASE_URL}/`, env.SUPABASE_SECRET_KEY)(run), true);
  const [url, init] = fetchMock.mock.calls[0].arguments;
  assert.equal(url, 'https://abc.supabase.co/rest/v1/rpc/save_run');
  const headers = init?.headers as Record<string, string>;
  assert.equal(headers.apikey, 'sb_secret_test');
  assert.equal(headers.authorization, undefined);
  assert.deepEqual(JSON.parse(String(init?.body)), { p_run: run });
});

test('an error response throws without repeating the key', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('{"code":"42501"}', { status: 401 }));
  await assert.rejects(createSaver(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY)(makeRun('r-1')), (err: Error) => {
    assert.match(err.message, /401.*42501/);
    assert.doesNotMatch(err.message, /sb_secret/);
    return true;
  });
});

test('settings: both or neither, a secret key, and https', () => {
  assert.equal(saverFromEnv({}), undefined);
  assert.equal(typeof saverFromEnv(env), 'function');
  assert.equal(typeof saverFromEnv({ ...env, SUPABASE_URL: 'http://127.0.0.1:54321' }), 'function');
  assert.throws(() => saverFromEnv({ SUPABASE_URL: env.SUPABASE_URL }), /both/);
  assert.throws(() => saverFromEnv({ ...env, SUPABASE_SECRET_KEY: 'sb_publishable_x' }), /sb_secret_/);
  assert.throws(() => saverFromEnv({ ...env, SUPABASE_URL: 'http://abc.supabase.co' }), /https/);
});

test('sync resends logged runs, skips broken lines and reports failures', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sync-'));
  const line = (id: string) => JSON.stringify(makeRun(id));
  await writeFile(join(dir, '2026-12-28.jsonl'), `${line('a')}\n{half\n`);
  await writeFile(join(dir, '2026-12-29.jsonl'), `${line('b')}\n${line('c')}\n`);
  const seen: string[] = [];
  const result = await syncRuns(dir, async (run: TriageRun) => {
    seen.push(run.emailId);
    if (run.emailId === 'b') throw new Error('nope');
    return run.emailId === 'c';
  });
  assert.deepEqual(seen, ['a', 'b', 'c']);
  assert.deepEqual(result, { added: 1, existing: 1, failed: 1, unreadable: 1 });
});

test('sync stops early when the database is down', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sync-'));
  await writeFile(join(dir, '2026-12-29.jsonl'), 'abcdef'.split('').map((id) => `${JSON.stringify(makeRun(id))}\n`).join(''));
  let calls = 0;
  const result = await syncRuns(dir, async () => {
    calls += 1;
    throw new Error('down');
  });
  assert.equal(calls, 3);
  assert.equal(result.failed, 3);
  assert.deepEqual(await syncRuns(join(dir, 'missing'), async () => true), { added: 0, existing: 0, failed: 0, unreadable: 0 });
});

async function postWith(t: TestContext, save: (run: TriageRun) => Promise<boolean>) {
  const dataDir = await mkdtemp(join(tmpdir(), 'mir-'));
  const server = createApp({ provider: new MockProvider(), secret: 'test-secret-0123456789', dailyCap: 5, dataDir, save });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/webhook/message`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-webhook-secret': 'test-secret-0123456789' },
    body: JSON.stringify({ from: { email: 'a@b.com' }, subject: 'Mugs', body: 'Do you sell wholesale?' }),
  });
}

test('the webhook copies each run to the database', async (t) => {
  const saved: string[] = [];
  const res = await postWith(t, async (run) => saved.push(run.emailId) > 0);
  assert.deepEqual(saved, [(await res.json()).emailId]);
});

test('a database that fails or hangs does not affect the caller', async (t) => {
  t.mock.method(console, 'error', () => {});
  assert.equal((await postWith(t, async () => Promise.reject(new Error('down')))).status, 200);
  assert.equal((await postWith(t, () => new Promise<never>(() => {}))).status, 200);
});
