import { RetryableError } from './types.ts';

/** POST JSON and return the parsed body. 429 and 5xx become RetryableError. */
export async function postJson(url: string, headers: Record<string, string>, body: unknown, timeoutMs = 60_000): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    // Network errors and timeouts are worth another try.
    throw new RetryableError(`request failed: ${(err as Error).message}`);
  }
  const text = await res.text();
  if (res.status === 429 || res.status >= 500) {
    throw new RetryableError(`HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  return JSON.parse(text);
}
