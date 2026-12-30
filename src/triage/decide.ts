import { checkDraft } from './draftCheck.ts';
import type { Email, Triage } from './schema.ts';

export type Action =
  | { type: 'upsert_contact'; email: string; name: string | null; company: string | null; source: string }
  | { type: 'create_task'; title: string; due: 'today' | 'tomorrow' | 'this_week' }
  | { type: 'draft_reply'; to: string; subject: string; body: string; warnings: string[]; status: 'pending_approval' }
  | { type: 'flag'; reason: string }
  | { type: 'archive'; reason: string };

/**
 * Plain code, no AI: turns a triage into actions.
 * The sender's address comes from the email itself, never from the model's output.
 * Replies are only drafts; a person approves them before anything is sent.
 */
export function decideActions(email: Email, triage: Triage | null, reviewReason?: string, listed?: ReadonlySet<string>): Action[] {
  if (!triage) return [{ type: 'flag', reason: `Needs a person: ${reviewReason ?? 'no triage'}` }];

  const to = email.from.email;
  const name = triage.contact.name ?? email.from.name ?? null;
  const replySubject = email.subject.toLowerCase().startsWith('re:') ? email.subject : `Re: ${email.subject}`;
  const draft = (): Action[] =>
    triage.reply_draft
      ? [{ type: 'draft_reply', to, subject: replySubject, body: triage.reply_draft, warnings: checkDraft(triage.reply_draft, listed), status: 'pending_approval' }]
      : [];
  const soon = triage.urgency === 'high' ? 'today' : 'tomorrow';

  if (triage.injection_detected) {
    // Never act on a message that tries to give orders; a person looks at it.
    return [
      { type: 'flag', reason: 'Possible prompt injection: check this message by hand' },
      ...(triage.category === 'spam' ? [{ type: 'archive', reason: 'spam' } as Action] : []),
    ];
  }

  const actions: Action[] = [];
  if (reviewReason) actions.push({ type: 'flag', reason: `Needs a person: ${reviewReason}` });

  switch (triage.category) {
    case 'new_lead':
      actions.push(
        { type: 'upsert_contact', email: to, name, company: triage.contact.company, source: 'inbox' },
        { type: 'create_task', title: `Follow up with ${name ?? to}: ${triage.summary}`, due: soon },
        ...draft(),
      );
      break;
    case 'order_issue':
      actions.push(
        { type: 'flag', reason: `Order issue${triage.order_number ? ` #${triage.order_number}` : ''}: ${triage.summary}` },
        { type: 'create_task', title: `Resolve order issue for ${name ?? to}`, due: 'today' },
        ...draft(),
      );
      break;
    case 'support':
      actions.push(...draft());
      break;
    case 'spam':
      actions.push({ type: 'archive', reason: 'spam' });
      break;
    case 'other':
      actions.push({ type: 'flag', reason: `Doesn't fit a category: ${triage.summary}` }, ...draft());
      break;
  }
  return actions;
}
