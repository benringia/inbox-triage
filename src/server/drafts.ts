import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import type { DraftRow, DraftStore } from '../store/drafts.ts';
import { checkDraft } from '../triage/draftCheck.ts';
import { readJson, send } from './httpUtil.ts';

const revision = z.number().int().positive();

// Postgres cannot store NUL.
const noNul = (text: string) => !text.includes('\u0000');

const BODIES = {
  approve: z.object({ revision, confirmWarnings: z.boolean().default(false) }),
  reject: z.object({}),
  edit: z
    .object({
      revision,
      // Longer than an incoming subject, to leave room for "Re: ".
      subject: z.string().trim().min(1).max(500).regex(/^[^\r\n]*$/, 'must be one line').refine(noNul, 'has a NUL character').optional(),
      body: z.string().trim().min(1).max(10_000).refine(noNul, 'has a NUL character').optional(),
    })
    .refine((edit) => edit.subject !== undefined || edit.body !== undefined, 'give a subject or a body'),
};

const ACTION_PATH = /^\/drafts\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(approve|reject|edit)$/i;

// Worked out from the text as it is now, so an edit cannot keep a stale all-clear.
const warningsFor = (draft: DraftRow, listed: ReadonlySet<string>) => checkDraft(`${draft.subject}\n${draft.body}`, listed);

const view = (listed: ReadonlySet<string>) => (draft: DraftRow) => ({
  id: draft.id,
  runId: draft.run_id,
  // Messages with no id of their own come from the contact form, where anyone can type any address.
  fromForm: draft.run_id?.startsWith('web-') ?? false,
  to: draft.to_email,
  subject: draft.subject,
  body: draft.body,
  status: draft.status,
  revision: draft.revision,
  edited: draft.edited_at !== null,
  createdAt: draft.created_at,
  warnings: warningsFor(draft, listed),
  category: draft.runs?.category ?? null,
  reviewReason: draft.runs?.review_reason ?? null,
  original: draft.runs?.email ?? null,
  decidedAt: draft.decided_at ?? null,
  sendState: draft.send_state ?? null,
  sentAt: draft.sent_at ?? null,
});

const notPending = { error: 'the draft was already decided or has changed: list it again' };

/** What was decided, for the dashboard. */
export async function sendHistory(res: ServerResponse, store: DraftStore, sending: boolean, listed: ReadonlySet<string>): Promise<void> {
  send(res, 200, { drafts: (await store.listDecided(sending)).map(view(listed)) });
}

/** Routes under /drafts. They record what a person decided; with `queue`, an approval also queues the reply. */
export async function handleDrafts(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  store: DraftStore,
  queue: boolean,
  listed: ReadonlySet<string>,
): Promise<void> {
  if (path === '/drafts') {
    if (req.method !== 'GET') return send(res, 405, { error: 'use GET' });
    return send(res, 200, { drafts: (await store.list()).map(view(listed)) });
  }

  const match = path.match(ACTION_PATH);
  if (!match) return send(res, 404, { error: 'not found' });
  if (req.method !== 'POST') return send(res, 405, { error: 'use POST' });
  const id = match[1];
  const action = match[2].toLowerCase() as keyof typeof BODIES;

  const json = await readJson(req, res);
  if (!json) return;
  const parsed = BODIES[action].safeParse(json.value);
  if (!parsed.success) {
    return send(res, 400, { error: 'invalid request', problems: parsed.error.issues.map((issue) => issue.message) });
  }
  const input = parsed.data as { revision?: number; confirmWarnings?: boolean; subject?: string; body?: string };

  const draft = await store.get(id);
  if (!draft) return send(res, 404, { error: 'no such draft' });
  if (draft.status !== 'pending_approval') return send(res, 409, notPending);
  if (input.revision !== undefined && input.revision !== draft.revision) return send(res, 409, notPending);

  const warnings = warningsFor(draft, listed);
  if (action === 'approve' && warnings.length && !input.confirmWarnings) {
    return send(res, 422, { error: 'check the warnings, then send confirmWarnings: true', warnings });
  }

  const changes: Partial<DraftRow> =
    action === 'edit'
      ? {
          ...(input.subject !== undefined && { subject: input.subject }),
          ...(input.body !== undefined && { body: input.body }),
          warnings: warningsFor({ ...draft, subject: input.subject ?? draft.subject, body: input.body ?? draft.body }, listed),
        }
      : action === 'approve'
        ? { status: 'approved', ...(queue && { send_state: 'queued' }) }
        : { status: 'rejected' };
  // The store checks status and revision again, so two requests at once cannot both win.
  const updated = await store.update(id, input.revision, changes);
  if (!updated) return send(res, 409, notPending);
  return send(res, 200, { draft: view(listed)({ ...draft, ...updated }) });
}
