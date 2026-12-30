import { readFile } from 'node:fs/promises';

// The model has a small context window: a longer file would push the instructions out of it.
const MAX_CHARS = 1500;

const DEFAULT_FILE = new URL('../shop/info.md', import.meta.url);

/** The shop's prices and facts that replies may quote, or '' when there is no file. */
export async function loadShopInfo(file: string | URL = DEFAULT_FILE): Promise<string> {
  const text = await readFile(file, 'utf8').catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return '';
    throw err;
  });
  // Line endings from Windows would cost tokens and count against the limit.
  const info = text.replace(/\r\n/g, '\n').trim();
  if (info.length > MAX_CHARS) throw new Error(`shop information is ${info.length} characters: keep it under ${MAX_CHARS}.`);
  return info;
}
