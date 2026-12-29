import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { z } from 'zod';
import type { LLMProvider } from '../llm/types.ts';
import { clearPending, savePending } from '../store/pending.ts';
import { logRun, prepareLog } from '../store/runLog.ts';
import type { SaveRun } from '../store/supabase.ts';
import type { Email } from '../triage/schema.ts';
import { heldRun, triageEmail, type TriageRun } from '../triage/triage.ts';
import { createDailyCap } from './dailyCap.ts';

const MAX_BODY_BYTES = 32 * 1024;

// No line breaks: name and subject end up in reply headers once mail is sent.
const oneLine = (max: number) => z.string().max(max).regex(/^[^\r\n]*$/, 'must be one line');

const MessageSchema = z.object({
  from: z.object({ name: oneLine(200).optional(), email: z.email().max(254) }),
  subject: oneLine(300).default(''),
  body: z.string().trim().min(1),
});

export interface AppOptions {
  provider: LLMProvider;
  secret: string;
  dailyCap: number;
  dataDir: string;
  minConfidence?: number;
  /** Copies a logged run to the database. */
  save?: SaveRun;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

const digest = (value: string) => createHash('sha256').update(value).digest();

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(JSON.stringify(body));
}

/** The body as text, or null if it is over the limit. The rest is read and thrown away. */
async function readBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  return size > MAX_BODY_BYTES ? null : Buffer.concat(chunks).toString('utf8');
}

export function createApp(options: AppOptions): Server {
  const { provider, dataDir, minConfidence, sleep } = options;
  const now = options.now ?? (() => new Date());
  const takeSlot = createDailyCap(dataDir, options.dailyCap);
  const expected = digest(options.secret);

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.url?.split('?')[0] !== '/webhook/message') return send(res, 404, { error: 'not found' });
    if (req.method !== 'POST') return send(res, 405, { error: 'use POST' });
    if (!timingSafeEqual(digest(String(req.headers['x-webhook-secret'] ?? '')), expected)) {
      return send(res, 401, { error: 'wrong or missing secret' });
    }
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
      return send(res, 415, { error: 'send application/json' });
    }

    const text = await readBody(req);
    if (text === null) return send(res, 413, { error: 'message is too large' });

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return send(res, 400, { error: 'invalid JSON' });
    }
    const parsed = MessageSchema.safeParse(json);
    if (!parsed.success) {
      const problems = parsed.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`);
      return send(res, 400, { error: 'invalid message', problems });
    }

    const received = now();
    const email: Email = { id: `web-${randomUUID()}`, ...parsed.data, receivedAt: received.toISOString() };
    // Before the cap: if the run cannot be saved, retries must not use up slots or model calls.
    await prepareLog(email.receivedAt, dataDir);
    // On disk before the slow part, so a restart mid-triage cannot lose it.
    await savePending(email, dataDir);
    const allowed = await takeSlot(email.receivedAt.slice(0, 10));
    let run: TriageRun;
    if (!allowed) {
      run = heldRun(email, provider, 'daily request cap reached');
    } else {
      run = await triageEmail(email, provider, { minConfidence, sleep }).catch(() =>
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

  return createServer((req, res) => {
    handle(req, res).catch((err: Error) => {
      // The message text stays out of the console.
      console.error(`webhook failed: ${err.message}`);
      if (!res.headersSent) send(res, 500, { error: 'could not save the message, please retry' });
    });
  });
}
