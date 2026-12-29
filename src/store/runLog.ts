import { appendFile, mkdir, open } from 'node:fs/promises';
import { join } from 'node:path';
import type { TriageRun } from '../triage/triage.ts';

/**
 * Makes sure the day's log can take a new line, and returns its path. Throws if it cannot be written.
 * A line cut short by an earlier crash is closed, so the next run does not get glued to it.
 */
export async function prepareLog(startedAt: string, dir = 'data/runs'): Promise<string> {
  await mkdir(dir, { recursive: true });
  const file = join(dir, `${startedAt.slice(0, 10)}.jsonl`);
  const handle = await open(file, 'a+');
  try {
    const info = await handle.stat();
    // Windows lets a folder be opened this way.
    if (!info.isFile()) throw new Error('the run log is not a file');
    const { size } = info;
    if (size > 0) {
      const { buffer } = await handle.read(Buffer.alloc(1), 0, 1, size - 1);
      if (buffer.toString() !== '\n') await handle.appendFile('\n');
    }
  } finally {
    await handle.close();
  }
  return file;
}

/** One JSON line per run, one file per day. The dashboard reads these later. */
export async function logRun(run: TriageRun, dir = 'data/runs'): Promise<string> {
  const file = await prepareLog(run.startedAt, dir);
  await appendFile(file, `${JSON.stringify(run)}\n`, 'utf8');
  return file;
}
