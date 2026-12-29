import type { LLMProvider } from '../llm/types.ts';
import { clearPending, listPending } from '../store/pending.ts';
import { logRun } from '../store/runLog.ts';
import { heldRun } from '../triage/triage.ts';

/**
 * Logs messages an earlier run of the server never finished, for a person to handle. No model call, so a
 * message that brought the server down cannot do it again. Returns how many were recovered.
 */
export async function recoverPending(provider: LLMProvider, dataDir: string, startedAt: string): Promise<number> {
  // Newer messages belong to requests this server is handling right now.
  const left = (await listPending(dataDir)).filter((email) => email.receivedAt < startedAt);
  for (const email of left) {
    await logRun(heldRun(email, provider, 'the server stopped before triage finished'), dataDir);
    await clearPending(email.id, dataDir);
  }
  return left.length;
}
