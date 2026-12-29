import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

const MAX_BODY_BYTES = 32 * 1024;

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Constant-time check of a secret header. */
export function hasSecret(req: IncomingMessage, header: string, secret: string): boolean {
  return timingSafeEqual(digest(String(req.headers[header] ?? '')), digest(secret));
}

export function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(JSON.stringify(body));
}

/** The body as text, or null if it is over the limit. The rest is read and thrown away. */
async function readBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  return size > MAX_BODY_BYTES ? null : Buffer.concat(chunks).toString('utf8');
}

/** The parsed JSON body. On a problem it answers the request itself and returns undefined. */
export async function readJson(req: IncomingMessage, res: ServerResponse): Promise<{ value: unknown } | undefined> {
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
    send(res, 415, { error: 'send application/json' });
    return undefined;
  }
  const text = await readBody(req);
  if (text === null) {
    send(res, 413, { error: 'message is too large' });
    return undefined;
  }
  try {
    return { value: JSON.parse(text) };
  } catch {
    send(res, 400, { error: 'invalid JSON' });
    return undefined;
  }
}
