import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDeferred } from '../dashboard/src/data/deferred.ts';

const setup = () => {
  const done: string[] = [];
  const waiting: (string | null)[] = [];
  const deferred = createDeferred((item) => waiting.push(item?.key ?? null));
  const queue = (key: string) => deferred.queue({ key, message: key, commit: () => void done.push(key) });
  return { deferred, queue, done, waiting };
};

test('a decision waits until the person moves on, however long that takes', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { deferred, queue, done, waiting } = setup();
  queue('a');
  t.mock.timers.tick(60 * 60 * 1000);
  assert.deepEqual(done, []);
  deferred.flush();
  assert.deepEqual(done, ['a']);
  assert.deepEqual(waiting, ['a', null]);
});

test('undo means it never happens', () => {
  const { deferred, queue, done } = setup();
  queue('a');
  deferred.undo();
  deferred.flush();
  assert.deepEqual(done, []);
});

test('the next decision, or a flush, commits the one waiting exactly once', () => {
  const { deferred, queue, done } = setup();
  queue('a');
  queue('b');
  assert.deepEqual(done, ['a']);
  deferred.flush();
  deferred.flush();
  assert.deepEqual(done, ['a', 'b']);
});

test('a key stays held until its commit has finished, so the old item does not flash back', async () => {
  let finish = () => {};
  const held: string[][] = [];
  const deferred = createDeferred((_, keys) => held.push(keys));
  deferred.queue({ key: 'a', message: 'a', commit: () => new Promise<void>((resolve) => (finish = resolve)) });
  deferred.flush();
  assert.deepEqual(held.at(-1), ['a']);
  finish();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(held.at(-1), []);
});
