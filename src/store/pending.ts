import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { EmailSchema, type Email } from '../triage/schema.ts';

/** Messages accepted but not yet logged, one file each, so a crash or restart cannot lose them. */
const folder = (dir: string) => join(dir, 'pending');
const fileFor = (id: string, dir: string) => join(folder(dir), `${id}.json`);

/** The id names the file, so it must be one the server made. */
export async function savePending(email: Email, dir: string): Promise<void> {
  await mkdir(folder(dir), { recursive: true });
  const file = fileFor(email.id, dir);
  // Write then rename, so a crash never leaves a half-written message behind.
  await writeFile(`${file}.tmp`, JSON.stringify(email), 'utf8');
  await rename(`${file}.tmp`, file);
}

export async function clearPending(id: string, dir: string): Promise<void> {
  await rm(fileFor(id, dir), { force: true });
}

/** Every readable pending message. Unreadable files are reported and left for a person. */
export async function listPending(dir: string): Promise<Email[]> {
  const names = await readdir(folder(dir)).catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return [];
    throw err;
  });
  const emails: Email[] = [];
  for (const name of names.filter((n) => n.endsWith('.json'))) {
    try {
      emails.push(EmailSchema.parse(JSON.parse(await readFile(join(folder(dir), name), 'utf8'))));
    } catch {
      console.error(`cannot read pending message ${name}: check it by hand`);
    }
  }
  return emails;
}
