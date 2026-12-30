import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import type { DraftRow, OutboxStore } from '../store/drafts.ts';
import { readJson, send } from './httpUtil.ts';
import { buildRaw } from './mime.ts';

export interface Sending {
  secret: string;
  /** When not empty, replies go to these addresses only. For testing. */
  onlyTo: string[];
  store: OutboxStore;
}

/** The sending settings from .env, or undefined when sending is off. */
export function sendSettings(env: NodeJS.ProcessEnv = process.env): Omit<Sending, 'store'> | undefined {
  const secret = env.SEND_SECRET;
  if (!secret) return undefined;
  if (secret.length < 16 || secret === env.WEBHOOK_SECRET || secret === env.APPROVAL_SECRET) {
    throw new Error('SEND_SECRET must be at least 16 characters and differ from the other secrets.');
  }
  const onlyTo = (env.SEND_ONLY_TO ?? '').split(',').map((address) => address.trim().toLowerCase()).filter(Boolean);
  // A list that was meant to limit sending must never turn into "send to anyone".
  if (env.SEND_ONLY_TO && !onlyTo.length) throw new Error('SEND_ONLY_TO is set but holds no address.');
  return { secret, onlyTo };
}

const PER_CLAIM = 5;
const MAX_WAIT_MS = 24 * 60 * 60_000;
// Long enough that the workflow, which runs every minute, should have finished.
const STUCK_MS = 10 * 60_000;
const OWNER_PATH = /^\/outbox\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(cancel|checked)$/i;
const Result = z.object({ sent: z.boolean() });
const RESULT_PATH = /^\/outbox\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/result$/i;

/** Too old to send: the person who approved it no longer expects it to go out. */
export const expired = (row: DraftRow, now: Date) =>
  row.send_state === 'queued' && now.getTime() - Date.parse(row.decided_at ?? '') > MAX_WAIT_MS;

function write(row: DraftRow): { id: string; raw: string; threadId: string | null } | null {
  const email = row.runs?.email;
  try {
    const raw = buildRaw({ to: row.to_email, subject: row.subject, body: row.body, messageIdHeader: email?.messageIdHeader });
    return { id: row.id, raw, threadId: email?.gmailThreadId ?? null };
  } catch (err) {
    console.error(`could not write reply ${row.id}: ${(err as Error).message}`);
    return null;
  }
}

/** Takes queued replies. Each is marked as sending before it leaves, so it is handed out at most once. */
async function claim({ store, onlyTo }: Sending, now: Date) {
  const replies = [];
  for (const row of await store.listSend(['queued'])) {
    if (replies.length === PER_CLAIM) break;
    const allowed = !onlyTo.length || onlyTo.includes(row.to_email.toLowerCase());
    const reply = allowed && !expired(row, now) ? write(row) : null;
    if (!reply) {
      await store.move(row.id, ['queued'], { send_state: 'failed' });
      continue;
    }
    if (await store.move(row.id, ['queued'], { send_state: 'sending', send_claimed_at: now.toISOString() })) replies.push(reply);
  }
  return replies;
}

const olderThan = (time: string | null | undefined, ms: number, now: Date) => now.getTime() - Date.parse(time ?? '') > ms;

const unconfirmed = (row: DraftRow, now: Date) =>
  row.send_state === 'failed' || (row.send_state === 'sending' && olderThan(row.send_claimed_at, STUCK_MS, now));

/** What the owner should know about: replies waiting too long, and replies that may not have gone out. */
async function problems({ store }: Sending, now: Date) {
  const replies = [];
  for (let row of await store.listSend(['queued', 'sending', 'failed'])) {
    if (expired(row, now)) row = (await store.move(row.id, ['queued'], { send_state: 'failed' })) ?? row;
    const waiting = row.send_state === 'queued' && olderThan(row.decided_at, STUCK_MS, now);
    if (!waiting && !unconfirmed(row, now)) continue;
    replies.push({ id: row.id, to: row.to_email, subject: row.subject, problem: waiting ? 'waiting' : 'unconfirmed' });
  }
  return replies;
}

/** Routes under /api/outbox, for the logged-in owner. */
export async function handleOwnerOutbox(req: IncomingMessage, res: ServerResponse, path: string, sending: Sending | undefined, now: Date): Promise<void> {
  if (path === '/outbox') {
    if (req.method !== 'GET') return send(res, 405, { error: 'use GET' });
    return send(res, 200, { sending: Boolean(sending), replies: sending ? await problems(sending, now) : [] });
  }
  const [, id, action] = OWNER_PATH.exec(path) ?? [];
  if (!sending || !id) return send(res, 404, { error: 'not found' });
  if (req.method !== 'POST') return send(res, 405, { error: 'use POST' });

  let updated: DraftRow | null = null;
  if (action!.toLowerCase() === 'cancel') {
    updated = await sending.store.move(id, ['queued'], { send_state: 'cancelled' });
  } else {
    const row = (await sending.store.listSend(['sending', 'failed'])).find((r) => r.id === id);
    if (row && unconfirmed(row, now)) updated = await sending.store.move(id, [row.send_state!], { send_state: 'checked' });
  }
  return updated ? send(res, 200, { ok: true }) : send(res, 409, { error: 'this reply has already changed: list it again' });
}

/** Routes under /outbox, for the workflow that sends. */
export async function handleOutbox(req: IncomingMessage, res: ServerResponse, path: string, sending: Sending, now: Date): Promise<void> {
  const id = RESULT_PATH.exec(path)?.[1];
  if (path !== '/outbox/claim' && !id) return send(res, 404, { error: 'not found' });
  if (req.method !== 'POST') return send(res, 405, { error: 'use POST' });
  if (!id) return send(res, 200, { replies: await claim(sending, now) });

  const json = await readJson(req, res);
  if (!json) return;
  const parsed = Result.safeParse(json.value);
  if (!parsed.success) return send(res, 400, { error: 'send {"sent": true or false}' });
  // "Sent" is the truth even after the owner looked; "not sent" only answers a reply still being sent.
  const updated = parsed.data.sent
    ? await sending.store.move(id, ['sending', 'checked'], { send_state: 'sent', sent_at: now.toISOString() })
    : await sending.store.move(id, ['sending'], { send_state: 'failed' });
  return updated ? send(res, 200, { ok: true }) : send(res, 409, { error: 'this reply was not being sent' });
}
