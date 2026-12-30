import { createHash, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { z } from 'zod';
import type { LLMProvider } from '../llm/types.ts';
import { clearPending, savePending } from '../store/pending.ts';
import type { DraftStore } from '../store/drafts.ts';
import { isLogged, logRun, prepareLog } from '../store/runLog.ts';
import type { SaveRun } from '../store/supabase.ts';
import type { Email } from '../triage/schema.ts';
import { heldRun, triageEmail, type TriageRun } from '../triage/triage.ts';
import { listedAmounts } from '../triage/draftCheck.ts';
import { handleApi, type Dashboard } from './api.ts';
import { createDailyCap } from './dailyCap.ts';
import { handleDrafts } from './drafts.ts';
import { hasSecret, readJson, send } from './httpUtil.ts';
import { handleOutbox, type Sending } from './outbox.ts';
import { readRuns, summarize } from './summary.ts';

// Postgres cannot store NUL, so a message holding one could never be copied to the database.
const text = z.string().transform((value) => value.replaceAll('\u0000', ''));

// No line breaks: name and subject end up in reply headers once mail is sent.
const oneLine = (max: number) => text.pipe(z.string().max(max).regex(/^[^\r\n]*$/, 'must be one line'));

const MessageSchema = z.object({
  /** The sender's own id for the message, such as Gmail's. A repeat of it is not triaged again. */
  messageId: oneLine(300).optional(),
  from: z.object({ name: oneLine(200).optional(), email: z.email().max(254) }),
  subject: oneLine(300).default(''),
  body: text.pipe(z.string().trim().min(1)),
  // For threading a reply. A badly shaped value is dropped: it must never cost the message.
  gmailThreadId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/).optional().catch(undefined),
  messageIdHeader: z.string().regex(/^<[^<>\s]{1,500}>$/).optional().catch(undefined),
});

export interface AppOptions {
  provider: LLMProvider;
  secret: string;
  dailyCap: number;
  dataDir: string;
  minConfidence?: number;
  /** Prices and facts a reply may quote (shop/info.md). */
  shopInfo?: string;
  /** Copies a logged run to the database. */
  save?: SaveRun;
  /** The /drafts routes exist only when this is set. */
  approvalSecret?: string;
  drafts?: DraftStore;
  /** Approved replies are queued, and /outbox exists, only when this is set. */
  sending?: Sending;
  /** The /api routes for the logged-in dashboard exist only when this and drafts are set. */
  dashboard?: Dashboard;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

export function createApp(options: AppOptions): Server {
  const { provider, dataDir, minConfidence, sleep } = options;
  const now = options.now ?? (() => new Date());
  const shopInfo = options.shopInfo ?? '';
  const listed = listedAmounts(shopInfo);
  const takeSlot = createDailyCap(dataDir, options.dailyCap);
  const { approvalSecret, drafts, dashboard, sending } = options;
  /** Ids being triaged now: they are not in the log yet. */
  const inFlight = new Set<string>();

  /** Saves, triages and logs one valid message, and answers the request. */
  const accept = async (res: ServerResponse, id: string, message: Omit<Email, 'id' | 'receivedAt'>): Promise<void> => {
    const received = now();
    const email: Email = { id, ...message, receivedAt: received.toISOString() };
    // Before the cap: if the run cannot be saved, retries must not use up slots or model calls.
    await prepareLog(email.receivedAt, dataDir);
    // On disk before the slow part, so a restart mid-triage cannot lose it.
    await savePending(email, dataDir);
    const allowed = await takeSlot(email.receivedAt.slice(0, 10));
    let run: TriageRun;
    if (!allowed) {
      run = heldRun(email, provider, 'daily request cap reached');
    } else {
      run = await triageEmail(email, provider, { minConfidence, sleep, shopInfo }).catch(() =>
        heldRun(email, provider, 'triage failed unexpectedly'),
      );
    }

    await logRun(run, dataDir);
    // The run is saved, so a failed cleanup must not turn into an error for the caller.
    await clearPending(email.id, dataDir).catch((err: Error) => console.error(`could not clear pending: ${err.message}`));
    // Not awaited: the run is already logged, and a slow database must not slow the caller.
    options.save?.(run).catch((err: Error) => console.error(`could not copy to database, run npm run sync: ${err.message}`));
    send(res, allowed ? 200 : 202, run);
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const path = req.url?.split('?')[0] ?? '';
    if (approvalSecret && (path === '/drafts' || path.startsWith('/drafts/'))) {
      // Its own secret: whatever submits messages must not be able to approve replies.
      if (!hasSecret(req, 'x-approval-secret', approvalSecret)) return send(res, 401, { error: 'wrong or missing secret' });
      if (!drafts) return send(res, 503, { error: 'the database is not configured' });
      return handleDrafts(req, res, path, drafts, Boolean(sending), listed).catch((err: Error) => {
        console.error(`draft request failed: ${err.message}`);
        if (!res.headersSent) send(res, 502, { error: 'database unavailable, please retry' });
      });
    }
    if (dashboard && drafts && path.startsWith('/api/')) {
      return handleApi(req, res, path, dashboard, drafts, sending, now(), listed).catch((err: Error) => {
        console.error(`dashboard request failed: ${err.message}`);
        if (!res.headersSent) send(res, 502, { error: 'database unavailable, please retry' });
      });
    }
    if (sending && path.startsWith('/outbox/')) {
      // Its own secret: these routes hand out addresses and reply text.
      if (!hasSecret(req, 'x-send-secret', sending.secret)) return send(res, 401, { error: 'wrong or missing secret' });
      return handleOutbox(req, res, path, sending, now()).catch((err: Error) => {
        console.error(`outbox request failed: ${err.message}`);
        if (!res.headersSent) send(res, 502, { error: 'database unavailable, please retry' });
      });
    }
    if (path === '/summary') {
      if (req.method !== 'GET') return send(res, 405, { error: 'use GET' });
      if (!hasSecret(req, 'x-webhook-secret', options.secret)) return send(res, 401, { error: 'wrong or missing secret' });
      const at = now();
      return send(res, 200, summarize(await readRuns(dataDir, at), at));
    }
    if (path !== '/webhook/message') return send(res, 404, { error: 'not found' });
    if (req.method !== 'POST') return send(res, 405, { error: 'use POST' });
    if (!hasSecret(req, 'x-webhook-secret', options.secret)) return send(res, 401, { error: 'wrong or missing secret' });
    const json = await readJson(req, res);
    if (!json) return;

    const parsed = MessageSchema.safeParse(json.value);
    if (!parsed.success) {
      const problems = parsed.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`);
      return send(res, 400, { error: 'invalid message', problems });
    }

    const { messageId, ...message } = parsed.data;
    const id = messageId
      ? `msg-${createHash('sha256').update(messageId).digest('hex').slice(0, 32)}`
      : `web-${randomUUID()}`;
    if (!messageId) return accept(res, id, message);
    const repeat = () => send(res, 200, { duplicate: true, emailId: id });
    if (inFlight.has(id)) return repeat();
    inFlight.add(id);
    try {
      if (await isLogged(id, dataDir)) return repeat();
      await accept(res, id, message);
    } finally {
      inFlight.delete(id);
    }
  };

  return createServer((req, res) => {
    handle(req, res).catch((err: Error) => {
      // The message text stays out of the console.
      console.error(`webhook failed: ${err.message}`);
      if (!res.headersSent) send(res, 500, { error: 'could not save the message, please retry' });
    });
  });
}
