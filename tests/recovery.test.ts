import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { MockProvider } from '../src/llm/mock.ts';
import type { LLMProvider } from '../src/llm/types.ts';
import { createApp } from '../src/server/app.ts';
import { recoverPending } from '../src/server/recover.ts';
import { savePending } from '../src/store/pending.ts';

const SECRET = 'test-secret-0123456789';
const LATER = '2999-01-01T00:00:00Z';
const tempDir = () => mkdtemp(join(tmpdir(), 'rec-'));
const logName = () => `${new Date().toISOString().slice(0, 10)}.jsonl`;
const pendingFiles = (dir: string) => readdir(join(dir, 'pending')).catch(() => [] as string[]);
const logged = async (dir: string) =>
  (await readFile(join(dir, logName()), 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line));

async function post(t: TestContext, dataDir: string, provider: LLMProvider) {
  const server = createApp({ provider, secret: SECRET, dailyCap: 10, dataDir, sleep: async () => {} });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/webhook/message`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-webhook-secret': SECRET },
    body: JSON.stringify({ from: { email: 'a@b.com' }, subject: 'Mugs', body: 'Do you sell wholesale?' }),
  });
}

test('a message stopped mid-triage is on disk and is held after a restart', async (t) => {
  const dataDir = await tempDir();
  let reached = () => {};
  const called = new Promise<void>((resolve) => (reached = resolve));
  const hangs: LLMProvider = {
    name: 'mock',
    model: 'hangs',
    complete: () => {
      reached();
      return new Promise<never>(() => {});
    },
  };
  post(t, dataDir, hangs).catch(() => {});
  await called;
  assert.equal((await pendingFiles(dataDir)).length, 1);

  const provider = new MockProvider();
  assert.equal(await recoverPending(provider, dataDir, LATER), 1);
  const [run] = await logged(dataDir);
  assert.equal(run.status, 'needs_review');
  assert.equal(run.email.body, 'Do you sell wholesale?');
  assert.match(run.reviewReason, /stopped/);
  assert.equal(provider.calls, 0);
  assert.deepEqual(await pendingFiles(dataDir), []);
  assert.equal(await recoverPending(provider, dataDir, LATER), 0);
});

test('a finished message leaves nothing pending', async (t) => {
  const dataDir = await tempDir();
  assert.equal((await post(t, dataDir, new MockProvider())).status, 200);
  assert.deepEqual(await pendingFiles(dataDir), []);
});

test('if logging fails after triage, the message stays pending', async (t) => {
  const dataDir = await tempDir();
  const breaksLog = new MockProvider(() => {
    rmSync(join(dataDir, logName()), { force: true });
    mkdirSync(join(dataDir, logName()));
    return '{}';
  });
  assert.equal((await post(t, dataDir, breaksLog)).status, 500);
  assert.equal((await pendingFiles(dataDir)).length, 1);
});

test('recovery skips messages newer than this start, and keeps files it cannot read', async () => {
  const dataDir = await tempDir();
  await savePending({ id: 'web-new', from: { email: 'a@b.com' }, subject: '', body: 'x', receivedAt: LATER }, dataDir);
  await writeFile(join(dataDir, 'pending', 'web-broken.json'), '{half');
  assert.equal(await recoverPending(new MockProvider(), dataDir, '2000-01-01T00:00:00Z'), 0);
  assert.deepEqual((await pendingFiles(dataDir)).sort(), ['web-broken.json', 'web-new.json']);
});
