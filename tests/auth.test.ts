import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAuth, dashboardFromEnv } from '../src/server/auth.ts';

const OWNER = 'owner@example.com';
const setup = () => {
  const clock = { now: 0 };
  const calls: string[] = [];
  // Knows two users; only one of them owns the shop.
  const signIn = async (email: string, password: string) => {
    calls.push(email);
    return password === 'right' && [OWNER, 'other@example.com'].includes(email.toLowerCase()) ? email : null;
  };
  return { auth: createAuth({ signIn, ownerEmail: OWNER, now: () => clock.now }), clock, calls };
};

test('the owner gets a session; wrong passwords and other users do not', async () => {
  const { auth, calls } = setup();
  assert.equal((await auth.login(OWNER, 'wrong')).ok, false);
  assert.equal((await auth.login('other@example.com', 'right')).ok, false);
  assert.ok(!calls.includes('other@example.com'), 'no password is checked for another address');
  const result = await auth.login('Owner@Example.com', 'right');
  assert.ok(result.ok && result.session.length >= 32);
  assert.equal(auth.has(result.session), true);
  assert.equal(auth.has('made-up'), false);
  assert.equal(auth.has(''), false);
});

test('a session ends after 8 hours or on logout', async () => {
  const { auth, clock } = setup();
  const first = await auth.login(OWNER, 'right');
  const second = await auth.login(OWNER, 'right');
  assert.ok(first.ok && second.ok);
  auth.logout(second.session);
  assert.equal(auth.has(second.session), false);
  clock.now = 8 * 60 * 60 * 1000 - 1;
  assert.equal(auth.has(first.session), true);
  clock.now += 1;
  assert.equal(auth.has(first.session), false);
});

test('five wrong tries block login for 15 minutes, even when sent all at once', async () => {
  const { auth, clock, calls } = setup();
  const results = await Promise.all(Array.from({ length: 20 }, () => auth.login(OWNER, 'wrong')));
  assert.equal(calls.length, 5);
  assert.equal(results.filter((r) => !r.ok && r.reason === 'locked').length, 15);
  assert.deepEqual(await auth.login(OWNER, 'right'), { ok: false, reason: 'locked' });
  clock.now = 15 * 60 * 1000;
  assert.equal((await auth.login(OWNER, 'right')).ok, true);
});

test('a sign-in service that is down is not counted as a wrong password', async () => {
  let down = true;
  const auth = createAuth({
    ownerEmail: OWNER,
    signIn: async (email) => {
      if (down) throw new Error('down');
      return email;
    },
  });
  for (let i = 0; i < 7; i++) assert.deepEqual(await auth.login(OWNER, 'right'), { ok: false, reason: 'unavailable' });
  down = false;
  assert.equal((await auth.login(OWNER, 'right')).ok, true);
});

test('live mode needs all its settings, and the publishable key', () => {
  const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_a', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_b', OWNER_EMAIL: OWNER };
  assert.equal(dashboardFromEnv({}), undefined);
  assert.equal(dashboardFromEnv({ SUPABASE_URL: env.SUPABASE_URL, SUPABASE_SECRET_KEY: env.SUPABASE_SECRET_KEY }), undefined);
  assert.equal(dashboardFromEnv(env)?.ownerEmail, OWNER);
  assert.throws(() => dashboardFromEnv({ ...env, OWNER_EMAIL: '' }), /OWNER_EMAIL/);
  assert.throws(() => dashboardFromEnv({ ...env, SUPABASE_PUBLISHABLE_KEY: 'sb_secret_c' }), /publishable/i);
  assert.throws(() => dashboardFromEnv({ ...env, SUPABASE_URL: '' }), /SUPABASE_URL/);
});
