import { appendFile, mkdir, open, readdir, readFile } from 'node:fs/promises';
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

/** Whether a run for this email is in any day's log. Quotes inside values are escaped, so only the field matches. */
export async function isLogged(emailId: string, dir = 'data/runs'): Promise<boolean> {
  const names = await readdir(dir).catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return [];
    throw err;
  });
  const field = `"emailId":${JSON.stringify(emailId)}`;
  for (const name of names.filter((n) => n.endsWith('.jsonl'))) {
    if ((await readFile(join(dir, name), 'utf8')).includes(field)) return true;
  }
  return false;
}

/** One JSON line per run, one file per day. The dashboard reads these later. */
export async function logRun(run: TriageRun, dir = 'data/runs'): Promise<string> {
  const file = await prepareLog(run.startedAt, dir);
  await appendFile(file, `${JSON.stringify(run)}\n`, 'utf8');
  return file;
}
