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
  runs?: { category: string | null; review_reason: string | null; email: { from: unknown; subject: string; body: string } };
}

export interface DraftStore {
  list(): Promise<DraftRow[]>;
  get(id: string): Promise<DraftRow | null>;
  /** Changes a pending draft, at that revision if one is given. Null when no such draft matched. */
  update(id: string, revision: number | undefined, changes: Partial<DraftRow>): Promise<DraftRow | null>;
}

const COLUMNS = 'id,run_id,to_email,subject,body,status,revision,created_at,edited_at,runs(category,review_reason,email:run->email)';

/** Ids go into the query string, so callers must pass only checked UUIDs. */
export function createDraftStore(url: string, key: string): DraftStore {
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

  return {
    list: () => request(`status=eq.pending_approval&select=${COLUMNS}&order=created_at.asc&limit=100`),
    get: async (id) => (await request(`id=eq.${id}&select=${COLUMNS}`))[0] ?? null,
    update: async (id, revision, changes) => {
      const atRevision = revision === undefined ? '' : `&revision=eq.${revision}`;
      const rows = await request(`id=eq.${id}&status=eq.pending_approval${atRevision}`, {
        method: 'PATCH',
        headers: { prefer: 'return=representation' },
        body: JSON.stringify(changes),
      });
      return rows[0] ?? null;
    },
  };
}
