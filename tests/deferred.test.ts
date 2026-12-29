import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createDeferred } from '../dashboard/src/data/deferred.ts';

const setup = (t: TestContext) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const done: string[] = [];
  const waiting: (string | null)[] = [];
  const deferred = createDeferred(5000, (item) => waiting.push(item?.key ?? null));
  const queue = (key: string) => deferred.queue({ key, message: key, commit: () => void done.push(key) });
  return { deferred, queue, done, waiting };
};

test('a decision happens only after the undo window', (t) => {
  const { queue, done, waiting } = setup(t);
  queue('a');
  t.mock.timers.tick(4999);
  assert.deepEqual(done, []);
  t.mock.timers.tick(1);
  assert.deepEqual(done, ['a']);
  assert.deepEqual(waiting, ['a', null]);
});

test('undo means it never happens', (t) => {
  const { deferred, queue, done } = setup(t);
  queue('a');
  deferred.undo();
  t.mock.timers.tick(10_000);
  assert.deepEqual(done, []);
});

test('the next decision, or a flush, commits the one waiting exactly once', (t) => {
  const { deferred, queue, done } = setup(t);
  queue('a');
  queue('b');
  assert.deepEqual(done, ['a']);
  deferred.flush();
  deferred.flush();
  t.mock.timers.tick(10_000);
  assert.deepEqual(done, ['a', 'b']);
});
