import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TriageRun } from '../triage/triage.ts';
import type { SaveRun } from './supabase.ts';

export interface SyncResult {
  added: number;
  existing: number;
  failed: number;
  unreadable: number;
}

// After this many failures in a row the database is taken to be down.
const GIVE_UP_AFTER = 3;

/** Sends every logged run, oldest first. Runs already stored are left alone, so it is safe to repeat. */
export async function syncRuns(dir: string, save: SaveRun): Promise<SyncResult> {
  const result: SyncResult = { added: 0, existing: 0, failed: 0, unreadable: 0 };
  const names = await readdir(dir).catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return [];
    throw err;
  });
  let inARow = 0;
  for (const name of names.filter((n) => n.endsWith('.jsonl')).sort()) {
    for (const line of (await readFile(join(dir, name), 'utf8')).split('\n').filter(Boolean)) {
      let run: TriageRun;
      try {
        run = JSON.parse(line);
      } catch {
        result.unreadable += 1;
        continue;
      }
      try {
        result[(await save(run)) ? 'added' : 'existing'] += 1;
        inARow = 0;
      } catch (err) {
        result.failed += 1;
        console.error(`could not sync ${run.emailId}: ${(err as Error).message}`);
        inARow += 1;
        if (inARow >= GIVE_UP_AFTER) return result;
      }
    }
  }
  return result;
}
