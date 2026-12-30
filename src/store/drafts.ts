export type SendState = 'queued' | 'sending' | 'sent' | 'failed' | 'checked' | 'cancelled';

export interface DraftRow {
  id: string;
  run_id?: string;
  to_email: string;
  subject: string;
  body: string;
  status: 'pending_approval' | 'approved' | 'rejected';
  revision: number;
  created_at: string;
  edited_at: string | null;
  warnings?: string[];
  decided_at?: string | null;
  send_state?: SendState | null;
  send_claimed_at?: string | null;
  sent_at?: string | null;
  runs?: { category: string | null; review_reason: string | null; email: { from: unknown; subject: string; body: string; gmailThreadId?: string; messageIdHeader?: string } };
}

export interface DraftStore {
  list(): Promise<DraftRow[]>;
  /** Approved and rejected drafts, newest decision first, at most 100. */
  listDecided(sending: boolean): Promise<DraftRow[]>;
  get(id: string): Promise<DraftRow | null>;
  /** Changes a pending draft, at that revision if one is given. Null when no such draft matched. */
  update(id: string, revision: number | undefined, changes: Partial<DraftRow>): Promise<DraftRow | null>;
}

export interface OutboxStore {
  /** Approved drafts in these states, oldest decision first, at most 100. */
  listSend(states: SendState[]): Promise<DraftRow[]>;
  /** Changes a draft only if it is still in one of `from`. Null when it was not. */
  move(id: string, from: SendState[], changes: Partial<DraftRow>): Promise<DraftRow | null>;
}

const COLUMNS = 'id,run_id,to_email,subject,body,status,revision,created_at,edited_at,runs(category,review_reason,email:run->email)';
// Asked for only when sending, so the approval queue works on a database without the sending migration.
const SEND_COLUMNS = `${COLUMNS},decided_at,send_state,send_claimed_at,sent_at`;

/** Ids go into the query string, so callers must pass only checked UUIDs. */
export function createDraftStore(url: string, key: string): DraftStore & OutboxStore {
  const table = `${url.replace(/\/+$/, '')}/rest/v1/drafts`;

  const request = async (query: string, init: RequestInit = {}): Promise<DraftRow[]> => {
    const res = await fetch(`${table}?${query}`, {
      ...init,
      headers: { 'content-type': 'application/json', apikey: key, ...(init.headers as Record<string, string>) },
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Supabase HTTP ${res.status}: ${text.slice(0, 200)}`);
    return JSON.parse(text);
  };

  const patch = async (query: string, changes: Partial<DraftRow>) => {
    const rows = await request(query, { method: 'PATCH', headers: { prefer: 'return=representation' }, body: JSON.stringify(changes) });
    return rows[0] ?? null;
  };

  return {
    list: () => request(`status=eq.pending_approval&select=${COLUMNS}&order=created_at.asc&limit=100`),
    get: async (id) => (await request(`id=eq.${id}&select=${COLUMNS}`))[0] ?? null,
    update: (id, revision, changes) => {
      const atRevision = revision === undefined ? '' : `&revision=eq.${revision}`;
      return patch(`id=eq.${id}&status=eq.pending_approval${atRevision}`, changes);
    },
    listDecided: (sending) =>
      request(`status=in.(approved,rejected)&select=${sending ? SEND_COLUMNS : `${COLUMNS},decided_at`}&order=decided_at.desc&limit=100`),
    listSend: (states) =>
      request(`status=eq.approved&send_state=in.(${states.join(',')})&select=${SEND_COLUMNS}&order=decided_at.asc&limit=100`),
    move: (id, from, changes) => patch(`id=eq.${id}&send_state=in.(${from.join(',')})`, changes),
  };
}
