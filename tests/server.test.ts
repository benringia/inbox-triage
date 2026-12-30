import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { keywordRules, MockProvider } from '../src/llm/mock.ts';
import { createApp } from '../src/server/app.ts';

const SECRET = 'test-secret-0123456789';
const message = { from: { name: 'Maya', email: 'maya@cafe.com' }, subject: 'Mugs', body: 'We are a cafe and want wholesale mugs.' };

async function start(t: TestContext, options: { dailyCap?: number; dataDir?: string } = {}) {
  const dataDir = options.dataDir ?? (await mkdtemp(join(tmpdir(), 'srv-')));
  const provider = new MockProvider(keywordRules);
  const server = createApp({ provider, secret: SECRET, dailyCap: options.dailyCap ?? 10, dataDir, sleep: async () => {} });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (body: unknown, headers: Record<string, string> = {}, path = '/webhook/message') =>
    fetch(url + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-webhook-secret': SECRET, ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  const logged = async () => {
    const files = (await readdir(dataDir)).filter((f) => f.endsWith('.jsonl'));
    const texts = await Promise.all(files.map((f) => readFile(join(dataDir, f), 'utf8')));
    return texts.join('').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  };
  return { url, post, logged, provider, dataDir };
}

test('a good message is triaged, logged and returned with a server-set id', async (t) => {
  const app = await start(t);
  const res = await app.post({ ...message, id: 'mine', receivedAt: '1999-01-01T00:00:00Z' });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const run = await res.json();
  assert.match(run.emailId, /^web-/);
  assert.notEqual(run.email.receivedAt, '1999-01-01T00:00:00Z');
  assert.equal(run.triage.category, 'new_lead');
  assert.deepEqual((await app.logged()).map((r) => r.emailId), [run.emailId]);
});

test('a wrong or missing secret gets 401 and nothing happens', async (t) => {
  const app = await start(t);
  for (const secret of ['', 'wrong', `${SECRET}x`]) {
    assert.equal((await app.post(message, { 'x-webhook-secret': secret })).status, 401);
  }
  assert.equal(app.provider.calls, 0);
  assert.equal((await app.logged()).length, 0);
});

test('other paths, methods and content types are refused', async (t) => {
  const app = await start(t);
  assert.equal((await app.post(message, {}, '/nope')).status, 404);
  assert.equal((await fetch(`${app.url}/webhook/message`)).status, 405);
  assert.equal((await app.post(message, { 'content-type': 'text/plain' })).status, 415);
  assert.equal(app.provider.calls, 0);
});

test('bad input gets 400 and no model call', async (t) => {
  const app = await start(t);
  const bad = [
    '{not json',
    'null',
    {},
    { ...message, from: { email: 'not-an-address' } },
    { ...message, body: '   ' },
    { ...message, subject: 'Hi\r\nBcc: x@y.com' },
    { ...message, from: { ...message.from, name: 'a\nb' } },
  ];
  for (const body of bad) assert.equal((await app.post(body)).status, 400, JSON.stringify(body));
  assert.equal(app.provider.calls, 0);
});

test('subject is optional', async (t) => {
  const app = await start(t);
  const res = await app.post({ from: { email: 'a@b.com' }, body: 'Hello' });
  assert.equal(res.status, 200);
  assert.ok((await res.json()).triage, 'an empty subject must still triage');
});

test('a large body is refused, with or without a declared length', async (t) => {
  const app = await start(t);
  const big = JSON.stringify({ ...message, body: 'x'.repeat(40_000) });
  assert.equal((await app.post(big)).status, 413);

  const status = await new Promise<number | undefined>((resolve, reject) => {
    const req = request(
      `${app.url}/webhook/message`,
      { method: 'POST', headers: { 'content-type': 'application/json', 'x-webhook-secret': SECRET } },
      (res) => resolve(res.resume().statusCode),
    );
    req.on('error', reject);
    req.write(big.slice(0, 20_000));
    req.end(big.slice(20_000));
  });
  assert.equal(status, 413);
  assert.equal(app.provider.calls, 0);
});

test('over the cap the message is held for a person, not lost', async (t) => {
  const app = await start(t, { dailyCap: 1 });
  assert.equal((await app.post(message)).status, 200);
  const res = await app.post({ ...message, body: 'second message' });
  assert.equal(res.status, 202);
  assert.equal((await res.json()).status, 'needs_review');
  assert.equal(app.provider.calls, 1);
  const held = (await app.logged()).find((r) => r.email.body === 'second message');
  assert.equal(held?.reviewReason, 'daily request cap reached');
});

test('if the run cannot be saved the caller gets 500, not success', async (t) => {
  const file = join(await mkdtemp(join(tmpdir(), 'srv-')), 'not-a-folder');
  await writeFile(file, '');
  const app = await start(t, { dataDir: file });
  const res = await app.post(message);
  assert.equal(res.status, 500);
  assert.equal((await res.text()).includes('not-a-folder'), false);
});

test('a half-written log line does not swallow the next run', async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'srv-'));
  const file = join(dataDir, `${new Date().toISOString().slice(0, 10)}.jsonl`);
  await writeFile(file, '{"emailId":"half');
  const app = await start(t, { dataDir });
  const run = await (await app.post(message)).json();
  const lines = (await readFile(file, 'utf8')).split('\n').filter(Boolean);
  assert.equal(lines.length, 2);
  assert.equal(JSON.parse(lines[1]).emailId, run.emailId);
});

test('an unwritable log uses up no cap and calls no model', async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'srv-'));
  await mkdir(join(dataDir, `${new Date().toISOString().slice(0, 10)}.jsonl`));
  const app = await start(t, { dataDir, dailyCap: 1 });
  for (let i = 0; i < 3; i++) assert.equal((await app.post(message)).status, 500);
  assert.equal(app.provider.calls, 0);
  assert.equal((await readdir(dataDir)).some((f) => f.startsWith('webhook-count')), false);
});

test('NUL characters are removed, since the database cannot store them', async (t) => {
  const app = await start(t);
  const run = await (await app.post({ from: { name: 'M\u0000', email: 'a@b.com' }, subject: 'S\u0000', body: 'Hi\u0000 there' })).json();
  assert.deepEqual([run.email.from.name, run.email.subject, run.email.body], ['M', 'S', 'Hi there']);
});

test('a message with a messageId is triaged once, however often it arrives', async (t) => {
  const app = await start(t, { dailyCap: 1 });
  const first = await (await app.post({ ...message, messageId: '18c2f0a9b1' })).json();
  assert.match(first.emailId, /^msg-[0-9a-f]{32}$/);
  const again = await app.post({ ...message, messageId: '18c2f0a9b1' });
  assert.equal(again.status, 200);
  assert.deepEqual(await again.json(), { duplicate: true, emailId: first.emailId });
  assert.equal(app.provider.calls, 1);
  assert.equal((await app.logged()).length, 1);
});

test('a repeat is still known after a restart', async (t) => {
  const before = await start(t);
  await before.post({ ...message, messageId: 'abc' });
  const after = await start(t, { dataDir: before.dataDir });
  assert.equal((await (await after.post({ ...message, messageId: 'abc' })).json()).duplicate, true);
  assert.equal(after.provider.calls, 0);
});

test('two copies arriving together are triaged once', async (t) => {
  const app = await start(t);
  const bodies = await Promise.all([1, 2].map(async () => (await app.post({ ...message, messageId: 'same' })).json()));
  assert.equal(bodies.filter((body) => body.duplicate).length, 1);
  assert.equal(app.provider.calls, 1);
});

test('messages without a messageId are never treated as repeats', async (t) => {
  const app = await start(t);
  await app.post(message);
  await app.post(message);
  assert.equal(app.provider.calls, 2);
});

test('keeps the thread values of a message', async (t) => {
  const app = await start(t);
  const res = await app.post({ ...message, messageId: 'g1', gmailThreadId: '18c2f0a9b1', messageIdHeader: '<abc@mail.example>' });
  const run = await res.json();
  assert.equal(run.email.gmailThreadId, '18c2f0a9b1');
  assert.equal(run.email.messageIdHeader, '<abc@mail.example>');
});

test('drops a badly shaped thread value but keeps the message', async (t) => {
  const app = await start(t);
  const res = await app.post({ ...message, gmailThreadId: 'a/b', messageIdHeader: '<a@b>\r\nBcc: x@y.com' });
  assert.equal(res.status, 200);
  const run = await res.json();
  assert.equal(run.email.gmailThreadId, undefined);
  assert.equal(run.email.messageIdHeader, undefined);
});
