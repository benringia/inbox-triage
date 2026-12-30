import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import type { DraftStore } from '../store/drafts.ts';
import type { RunStore } from '../store/runs.ts';
import { SESSION_SECONDS, type Auth } from './auth.ts';
import { handleDrafts, sendHistory } from './drafts.ts';
import { readJson, send } from './httpUtil.ts';
import { handleOwnerOutbox, type Sending } from './outbox.ts';

const Credentials = z.object({ email: z.string().max(254), password: z.string().min(1).max(200) });
const RUN_PATH = /^\/api\/runs\/([\w-]{1,100})$/;
const LOGIN_STATUS = { wrong: 401, locked: 429, unavailable: 502 } as const;

const sessionOf = (req: IncomingMessage) => /(?:^|;\s*)session=([0-9a-f]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '';

const cookie = (value: string, maxAge: number) => `session=${value}; HttpOnly; SameSite=Strict; Secure; Path=/api; Max-Age=${maxAge}`;

export interface Dashboard {
  auth: Auth;
  runs: RunStore;
}

/** Routes under /api, for the logged-in dashboard only. */
export async function handleApi(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  { auth, runs }: Dashboard,
  drafts: DraftStore,
  sending: Sending | undefined,
  now: Date,
  listed: ReadonlySet<string>,
): Promise<void> {
  // Another website cannot add this header without a preflight, which is never allowed here.
  if (req.headers['x-dashboard'] !== '1') return send(res, 403, { error: 'dashboard requests only' });
  const post = req.method === 'POST';

  if (path === '/api/login') {
    if (!post) return send(res, 405, { error: 'use POST' });
    const json = await readJson(req, res);
    if (!json) return;
    const parsed = Credentials.safeParse(json.value);
    if (!parsed.success) return send(res, 400, { error: 'give an email and a password' });
    const result = await auth.login(parsed.data.email, parsed.data.password);
    if (!result.ok) return send(res, LOGIN_STATUS[result.reason], { error: result.reason });
    res.setHeader('set-cookie', cookie(result.session, SESSION_SECONDS));
    return send(res, 200, { ok: true });
  }

  if (!auth.has(sessionOf(req))) return send(res, 401, { error: 'log in first' });

  if (path === '/api/logout') {
    if (!post) return send(res, 405, { error: 'use POST' });
    auth.logout(sessionOf(req));
    res.setHeader('set-cookie', cookie('', 0));
    return send(res, 200, { ok: true });
  }
  if (path === '/api/drafts' || path.startsWith('/api/drafts/')) return handleDrafts(req, res, path.slice('/api'.length), drafts, Boolean(sending), listed);
  if (path === '/api/outbox' || path.startsWith('/api/outbox/')) return handleOwnerOutbox(req, res, path.slice('/api'.length), sending, now);
  if (req.method !== 'GET') return send(res, 405, { error: 'use GET' });
  if (path === '/api/history') return sendHistory(res, drafts, Boolean(sending), listed);
  if (path === '/api/session') return send(res, 200, { ok: true });
  if (path === '/api/runs') return send(res, 200, { runs: await runs.list() });
  const id = RUN_PATH.exec(path)?.[1];
  const run = id ? await runs.get(id) : null;
  return run ? send(res, 200, { run }) : send(res, 404, { error: 'not found' });
}
