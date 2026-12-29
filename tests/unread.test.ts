import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newIds } from '../dashboard/src/data/unread.ts';

const mail = (emailId: string, receivedAt: string) => ({ emailId, email: { receivedAt } });
const inbox = [mail('old', '2026-12-20T09:00:00Z'), mail('edge', '2026-12-25T09:00:00Z'), mail('latest', '2026-12-27T09:00:00Z')];

test('new means arrived within two days of the latest email and not looked at yet', () => {
  assert.deepEqual([...newIds(inbox, [])], ['edge', 'latest']);
  assert.deepEqual([...newIds(inbox, ['latest'])], ['edge']);
});

test('an empty inbox has nothing new', () => {
  assert.deepEqual([...newIds([], [])], []);
});
