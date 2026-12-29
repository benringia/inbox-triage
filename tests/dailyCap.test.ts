import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createDailyCap } from '../src/server/dailyCap.ts';

const tempDir = () => mkdtemp(join(tmpdir(), 'cap-'));

test('allows up to the limit, then refuses, even after a restart', async () => {
  const dir = await tempDir();
  const take = createDailyCap(dir, 2);
  assert.equal(await take('2026-12-29'), true);
  assert.equal(await take('2026-12-29'), true);
  assert.equal(await take('2026-12-29'), false);
  assert.equal(await createDailyCap(dir, 2)('2026-12-29'), false);
  assert.equal(await take('2026-12-30'), true);
});

test('parallel requests cannot pass the limit', async () => {
  const take = createDailyCap(await tempDir(), 3);
  const results = await Promise.all(Array.from({ length: 10 }, () => take('2026-12-29')));
  assert.equal(results.filter(Boolean).length, 3);
});

test('a damaged count file refuses rather than allowing unlimited calls', async () => {
  const dir = await tempDir();
  await writeFile(join(dir, 'webhook-count-2026-12-29.txt'), 'oops');
  assert.equal(await createDailyCap(dir, 5)('2026-12-29'), false);
});
