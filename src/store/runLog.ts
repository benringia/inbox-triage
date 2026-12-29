import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { TriageRun } from '../triage/triage.ts';

/** One JSON line per run, one file per day. The dashboard reads these later. */
export async function logRun(run: TriageRun, dir = 'data/runs'): Promise<string> {
  await mkdir(dir, { recursive: true });
  const file = join(dir, `${run.startedAt.slice(0, 10)}.jsonl`);
  await appendFile(file, `${JSON.stringify(run)}\n`, 'utf8');
  return file;
}
