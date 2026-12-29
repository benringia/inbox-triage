import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Counts model calls per day on disk, so a restart does not reset the cap.
 * Returns true if this message may call the model. One server process only.
 */
export function createDailyCap(dir: string, limit: number): (day: string) => Promise<boolean> {
  let queue: Promise<unknown> = Promise.resolve();

  const take = async (day: string): Promise<boolean> => {
    try {
      await mkdir(dir, { recursive: true });
      const file = join(dir, `webhook-count-${day}.txt`);
      const text = await readFile(file, 'utf8').catch((err: NodeJS.ErrnoException) => {
        if (err.code === 'ENOENT') return '0';
        throw err;
      });
      const count = /^\d+$/.test(text) ? Number(text) : NaN;
      // A damaged count compares false, so it refuses.
      if (!(count < limit)) return false;
      await writeFile(file, String(count + 1), 'utf8');
      return true;
    } catch {
      return false;
    }
  };

  // Calls run one at a time, so parallel requests cannot read the same count.
  return (day) => {
    const result = queue.then(() => take(day));
    queue = result;
    return result;
  };
}
