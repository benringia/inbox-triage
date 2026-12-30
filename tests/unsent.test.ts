import assert from 'node:assert/strict';
import { test } from 'node:test';
import { notSaved, settleReply } from '../dashboard/src/data/unsent.ts';

test('with sending on, a lost approval is reported as unknown, not as unsaved', () => {
  assert.match(notSaved(true), /may still be sent/);
  assert.doesNotMatch(notSaved(true), /not saved\./);
  assert.match(notSaved(false), /was not saved/);
});

const fine = async () => {};
const broken = () => Promise.reject(new Error('down'));

test('a settle that worked says nothing, even if the list cannot be reloaded', async () => {
  assert.equal(await settleReply(async () => true, fine), '');
  assert.equal(await settleReply(async () => true, broken), '');
});

test('a refused settle says so, and a lost answer is not called a failure', async () => {
  let reloads = 0;
  const reload = async () => void reloads++;
  assert.match(await settleReply(async () => false, reload), /had already changed/);
  const lost = await settleReply(broken, reload);
  assert.match(lost, /Could not confirm/);
  assert.doesNotMatch(lost, /nothing was done/);
  assert.equal(reloads, 2);
});
