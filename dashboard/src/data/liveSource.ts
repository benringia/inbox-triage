import type { DataSource, Decision, Draft, Outbox, Refusal, Run } from './types.ts';

/** The session is gone: show the login screen. */
export class SignedOut extends Error {}

export type LoginResult = 'ok' | 'wrong' | 'locked' | 'unavailable';

export interface LiveSource extends DataSource {
  login(email: string, password: string): Promise<LoginResult>;
  logout(): Promise<void>;
  outbox(): Promise<Outbox>;
  /** False when the reply had already changed. */
  settle(id: string, action: 'cancel' | 'checked'): Promise<boolean>;
}

const REFUSALS: Record<number, Refusal> = { 400: 'empty', 404: 'not-found', 409: 'stale', 422: 'confirm-warnings' };

type ServerDraft = Omit<Draft, 'email'> & { original: Draft['email'] | null };

const toDraft = ({ original, ...draft }: ServerDraft): Draft => ({ ...draft, email: original ?? undefined });

/** Real data through the server. The login cookie travels by itself and scripts never see it. */
export function createLiveSource(request: typeof fetch, onSignedOut: () => void): LiveSource {
  // The server lists only waiting drafts, so decided ones are remembered for the progress count.
  const decided = new Map<string, Draft>();

  const call = (path: string, body?: unknown) =>
    request(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', 'x-dashboard': '1' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  const signedIn = async (path: string, body?: unknown) => {
    const res = await call(path, body);
    if (res.status === 401) {
      onSignedOut();
      throw new SignedOut('log in again');
    }
    return res;
  };

  const read = async <T>(path: string): Promise<T> => {
    const res = await signedIn(path);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json() as Promise<T>;
  };

  const decide = async (id: string, action: string, body: object): Promise<Decision> => {
    const res = await signedIn(`/api/drafts/${encodeURIComponent(id)}/${action}`, body);
    const reason = REFUSALS[res.status];
    if (reason) return { ok: false, reason };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const draft = toDraft(((await res.json()) as { draft: ServerDraft }).draft);
    if (draft.status !== 'pending_approval') decided.set(draft.id, draft);
    return { ok: true, draft };
  };

  return {
    login: async (email, password) => {
      const res = await call('/api/login', { email, password });
      if (res.ok) return 'ok';
      if (res.status === 401) return 'wrong';
      return res.status === 429 ? 'locked' : 'unavailable';
    },
    logout: async () => {
      const res = await call('/api/logout', {});
      // 401: the session had already ended.
      if (!res.ok && res.status !== 401) throw new Error(`HTTP ${res.status}`);
      decided.clear();
    },
    outbox: () => read<Outbox>('/api/outbox'),
    settle: async (id, action) => {
      const res = await signedIn(`/api/outbox/${encodeURIComponent(id)}/${action}`, {});
      if (res.status === 409) return false;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return true;
    },
    listRuns: async () => (await read<{ runs: Run[] }>('/api/runs')).runs,
    getRun: async (id) => {
      const res = await signedIn(`/api/runs/${encodeURIComponent(id)}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return ((await res.json()) as { run: Run }).run;
    },
    listHistory: async () => (await read<{ drafts: ServerDraft[] }>('/api/history')).drafts.map(toDraft),
    listDrafts: async () => {
      const waiting = (await read<{ drafts: ServerDraft[] }>('/api/drafts')).drafts.map(toDraft);
      const ids = new Set(waiting.map((draft) => draft.id));
      return [...waiting, ...[...decided.values()].filter((draft) => !ids.has(draft.id))];
    },
    // Scores come from made-up emails, so there are none for real mail.
    scores: async () => [],
    approve: (id, revision, confirmWarnings) => decide(id, 'approve', { revision, confirmWarnings }),
    reject: (id) => decide(id, 'reject', {}),
    edit: (id, revision, changes) => decide(id, 'edit', { revision, ...changes }),
  };
}
