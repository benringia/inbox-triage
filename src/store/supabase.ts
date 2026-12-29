import type { TriageRun } from '../triage/triage.ts';

/** Stores one run. Resolves true if it was new, false if it was already there. */
export type SaveRun = (run: TriageRun) => Promise<boolean>;

export function createSaver(url: string, key: string): SaveRun {
  const endpoint = `${url.replace(/\/+$/, '')}/rest/v1/rpc/save_run`;
  return async (run) => {
    const res = await fetch(endpoint, {
      method: 'POST',
      // Secret keys go in apikey, not Authorization.
      headers: { 'content-type': 'application/json', apikey: key },
      body: JSON.stringify({ p_run: run }),
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Supabase HTTP ${res.status}: ${text.slice(0, 200)}`);
    return text === 'true';
  };
}

/** The checked connection settings in .env, or undefined when Supabase is not configured. */
export function supabaseFromEnv(env: NodeJS.ProcessEnv = process.env): { url: string; key: string } | undefined {
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_SECRET_KEY;
  if (!url && !key) return undefined;
  if (!url || !key) throw new Error('Set both SUPABASE_URL and SUPABASE_SECRET_KEY, or neither.');
  if (!key.startsWith('sb_secret_')) throw new Error('SUPABASE_SECRET_KEY must be the secret key, starting sb_secret_.');
  const { protocol, hostname } = new URL(url);
  const local = hostname === 'localhost' || hostname === '127.0.0.1';
  if (protocol !== 'https:' && !local) throw new Error('SUPABASE_URL must use https.');
  return { url, key };
}

export function saverFromEnv(env: NodeJS.ProcessEnv = process.env): SaveRun | undefined {
  const config = supabaseFromEnv(env);
  return config && createSaver(config.url, config.key);
}
