import { randomBytes } from 'node:crypto';
import { supabaseFromEnv } from '../store/supabase.ts';

export const SESSION_SECONDS = 8 * 60 * 60;
const MAX_TRIES = 5;
const LOCK_MS = 15 * 60 * 1000;

/** The signed-in address, or null for a wrong password. Throws when the service cannot be asked. */
export type SignIn = (email: string, password: string) => Promise<string | null>;

export type Login = { ok: true; session: string } | { ok: false; reason: 'wrong' | 'locked' | 'unavailable' };

export interface Auth {
  login(email: string, password: string): Promise<Login>;
  has(session: string): boolean;
  logout(session: string): void;
}

/** One owner, sessions in memory: a restart signs everyone out. */
export function createAuth(options: { signIn: SignIn; ownerEmail: string; now?: () => number }): Auth {
  const now = options.now ?? Date.now;
  const owner = options.ownerEmail.toLowerCase();
  const sessions = new Map<string, number>();
  let tries = 0;
  let lockedUntil = 0;

  const isOwner = (email: string) => email.toLowerCase() === owner;

  return {
    login: async (email, password) => {
      if (lockedUntil && now() >= lockedUntil) {
        tries = 0;
        lockedUntil = 0;
      }
      if (tries >= MAX_TRIES) return { ok: false, reason: 'locked' };
      // Counted before the slow check, so a burst of guesses cannot all get through.
      tries += 1;
      let signedIn: string | null;
      try {
        signedIn = isOwner(email) ? await options.signIn(email, password) : null;
      } catch (err) {
        tries -= 1;
        console.error(`login check failed: ${(err as Error).message}`);
        return { ok: false, reason: 'unavailable' };
      }
      if (!signedIn || !isOwner(signedIn)) {
        if (tries >= MAX_TRIES) lockedUntil = now() + LOCK_MS;
        return { ok: false, reason: 'wrong' };
      }
      tries = 0;
      const session = randomBytes(32).toString('hex');
      sessions.set(session, now() + SESSION_SECONDS * 1000);
      return { ok: true, session };
    },
    has: (session) => (sessions.get(session) ?? 0) > now(),
    logout: (session) => void sessions.delete(session),
  };
}

export function supabaseSignIn(url: string, publishableKey: string): SignIn {
  const endpoint = `${url.replace(/\/+$/, '')}/auth/v1/token?grant_type=password`;
  return async (email, password) => {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', apikey: publishableKey },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
    });
    if (res.status === 400) return null;
    // The body is left out of the message: it may repeat what was sent.
    if (!res.ok) throw new Error(`Supabase HTTP ${res.status}`);
    const body = (await res.json()) as { user?: { email?: string } };
    return body.user?.email ?? null;
  };
}

/** The live dashboard settings, or undefined when it is not switched on. */
export function dashboardFromEnv(env: NodeJS.ProcessEnv = process.env) {
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY;
  const ownerEmail = env.OWNER_EMAIL;
  if (!publishableKey && !ownerEmail) return undefined;
  const supabase = supabaseFromEnv(env);
  if (!supabase || !publishableKey || !ownerEmail) {
    throw new Error('Live mode needs SUPABASE_URL, SUPABASE_SECRET_KEY, SUPABASE_PUBLISHABLE_KEY and OWNER_EMAIL.');
  }
  if (!publishableKey.startsWith('sb_publishable_')) throw new Error('SUPABASE_PUBLISHABLE_KEY must be the publishable key, starting sb_publishable_.');
  return { ...supabase, publishableKey, ownerEmail };
}
