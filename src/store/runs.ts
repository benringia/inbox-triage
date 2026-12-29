import type { TriageRun } from '../triage/triage.ts';

export interface RunStore {
  list(): Promise<TriageRun[]>;
  get(id: string): Promise<TriageRun | null>;
}

/** Ids go into the query string, so callers must pass only checked ids. */
export function createRunStore(url: string, key: string): RunStore {
  const table = `${url.replace(/\/+$/, '')}/rest/v1/runs`;

  const request = async (query: string): Promise<TriageRun[]> => {
    const res = await fetch(`${table}?select=run&${query}`, {
      headers: { apikey: key },
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Supabase HTTP ${res.status}: ${text.slice(0, 200)}`);
    return (JSON.parse(text) as { run: TriageRun }[]).map((row) => row.run);
  };

  return {
    list: () => request('order=started_at.desc&limit=100'),
    get: async (id) => (await request(`id=eq.${id}`))[0] ?? null,
  };
}
