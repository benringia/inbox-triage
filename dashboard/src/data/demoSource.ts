import { checkDraft } from '../../../src/triage/draftCheck.ts';
import type { DataSource, Decision, DemoData, Draft } from './types.ts';

/** Made-up data held in memory: a reload puts every draft back. Same approval rules as the server. */
export function createDemoSource(data: DemoData, listed?: ReadonlySet<string>): DataSource {
  const drafts: Draft[] = data.runs.flatMap((run) =>
    run.actions.flatMap((action) =>
      action.type === 'draft_reply'
        ? [{ id: run.emailId, runId: run.emailId, to: action.to, subject: action.subject, body: action.body, status: 'pending_approval' as const, revision: 1 }]
        : [],
    ),
  );

  // Newest first. A reload forgets it, like the drafts.
  const history: Draft[] = [];
  const record = (draft: Draft, status: 'approved' | 'rejected') => {
    Object.assign(draft, { status, decidedAt: new Date().toISOString() });
    history.unshift(draft);
  };

  const decide = (id: string, revision: number | undefined, change: (draft: Draft) => Decision | void): Decision => {
    const draft = drafts.find((d) => d.id === id);
    if (!draft) return { ok: false, reason: 'not-found' };
    if (draft.status !== 'pending_approval' || (revision !== undefined && revision !== draft.revision)) {
      return { ok: false, reason: 'stale' };
    }
    return change(draft) ?? { ok: true, draft: { ...draft } };
  };

  return {
    listRuns: async () => data.runs,
    getRun: async (id) => data.runs.find((run) => run.emailId === id) ?? null,
    listDrafts: async () => drafts.map((draft) => ({ ...draft })),
    listHistory: async () => history.map((draft) => ({ ...draft })),
    scores: async () => data.scores,
    approve: async (id, revision, confirmWarnings) =>
      decide(id, revision, (draft) => {
        if (!confirmWarnings && checkDraft(`${draft.subject}\n${draft.body}`, listed).length) return { ok: false, reason: 'confirm-warnings' };
        record(draft, 'approved');
      }),
    reject: async (id) =>
      decide(id, undefined, (draft) => {
        record(draft, 'rejected');
      }),
    edit: async (id, revision, { subject, body }) =>
      decide(id, revision, (draft) => {
        if (!subject.trim() || !body.trim()) return { ok: false, reason: 'empty' };
        Object.assign(draft, { subject: subject.trim(), body: body.trim(), revision: draft.revision + 1 });
      }),
  };
}
