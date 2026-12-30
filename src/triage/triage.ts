import { costUsd } from '../llm/pricing.ts';
import { RetryableError, type CompletionResult, type LLMProvider, type Usage } from '../llm/types.ts';
import { decideActions, type Action } from './decide.ts';
import { listedAmounts } from './draftCheck.ts';
import { looksLikeInjection } from './injection.ts';
import { buildRepairPrompt, buildUserPrompt, systemPrompt, MAX_EMAIL_CHARS } from './prompt.ts';
import { withQuote } from './quote.ts';
import { TriageSchema, type Email, type Triage } from './schema.ts';

export interface Step {
  kind: 'call' | 'repair';
  attempt: number;
  ms: number;
  usage: Usage;
  ok: boolean;
  error?: string;
  output?: string;
}

export interface TriageRun {
  emailId: string;
  /** What the model saw. Kept so a held message can still be handled. */
  email: Email;
  provider: string;
  model: string;
  startedAt: string;
  status: 'handled' | 'needs_review';
  reviewReason?: string;
  triage: Triage | null;
  actions: Action[];
  steps: Step[];
  usage: Usage;
  costUsd: number | null;
  ms: number;
}

export interface TriageOptions {
  /** Prices and facts a reply may quote (shop/info.md). */
  shopInfo?: string;
  minConfidence?: number;
  /** Extra tries after a rate limit, timeout or server error. */
  maxRetries?: number;
  /** Waits between retries; tests pass a no-op. */
  sleep?: (ms: number) => Promise<void>;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Pull a JSON object out of a model reply: skips thinking blocks, code fences and stray text. */
export function extractJson(text: string): unknown {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('no JSON object in the reply');
  return JSON.parse(cleaned.slice(start, end + 1));
}

/** Check a reply against the schema; returns the triage or a short reason it failed. */
export function parseTriage(text: string): { ok: true; triage: Triage } | { ok: false; problem: string } {
  let raw: unknown;
  try {
    raw = extractJson(text);
  } catch (err) {
    return { ok: false, problem: `it was not valid JSON (${(err as Error).message})` };
  }
  const result = TriageSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    return { ok: false, problem: `it did not match the schema (${issues})` };
  }
  return { ok: true, triage: result.data };
}

function emptyRun(email: Email, provider: LLMProvider): TriageRun {
  return {
    emailId: email.id,
    email,
    provider: provider.name,
    model: provider.model,
    startedAt: new Date().toISOString(),
    status: 'needs_review',
    triage: null,
    actions: [],
    steps: [],
    usage: { inputTokens: 0, outputTokens: 0 },
    costUsd: 0,
    ms: 0,
  };
}

/** A run for a message that goes straight to a person, with no model call. */
export function heldRun(email: Email, provider: LLMProvider, reason: string): TriageRun {
  return { ...emptyRun(email, provider), reviewReason: reason, actions: decideActions(email, null, reason) };
}

export async function triageEmail(email: Email, provider: LLMProvider, options: TriageOptions = {}): Promise<TriageRun> {
  const minConfidence = options.minConfidence ?? 0.7;
  const maxRetries = options.maxRetries ?? 2;
  const sleep = options.sleep ?? wait;
  const started = performance.now();
  const system = systemPrompt(options.shopInfo ?? '');
  const listed = listedAmounts(options.shopInfo ?? '');
  const steps: Step[] = [];

  const run: TriageRun = {
    ...emptyRun(email, provider),
    steps,
  };

  const finish = (status: TriageRun['status'], triage: Triage | null, reviewReason?: string): TriageRun => {
    run.status = status;
    run.triage = triage;
    run.reviewReason = reviewReason;
    run.actions = decideActions(email, triage, reviewReason, listed);
    for (const step of steps) {
      run.usage.inputTokens += step.usage.inputTokens;
      run.usage.outputTokens += step.usage.outputTokens;
    }
    run.costUsd = costUsd(provider.name, provider.model, run.usage);
    run.ms = Math.round(performance.now() - started);
    return run;
  };

  // One call, retried on rate limits, timeouts and server errors.
  const call = async (kind: Step['kind'], user: string): Promise<CompletionResult | { error: string }> => {
    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      try {
        const result = await provider.complete({ system, user, json: true });
        steps.push({ kind, attempt, ms: result.ms, usage: result.usage, ok: true, output: result.text });
        return result;
      } catch (err) {
        const message = (err as Error).message;
        steps.push({ kind, attempt, ms: 0, usage: { inputTokens: 0, outputTokens: 0 }, ok: false, error: message });
        if (!(err instanceof RetryableError) || attempt > maxRetries) return { error: message };
        await sleep(1000 * 2 ** (attempt - 1));
      }
    }
    return { error: 'unreachable' };
  };

  const userPrompt = buildUserPrompt(email);
  const first = await call('call', userPrompt);
  if ('error' in first) return finish('needs_review', null, `the model could not be reached: ${first.error}`);

  let parsed = parseTriage(first.text);
  if (!parsed.ok) {
    // One repair attempt: show the model what it sent and what was wrong.
    const repair = await call('repair', `${userPrompt}\n\n${buildRepairPrompt(first.text, parsed.problem)}`);
    if ('error' in repair) return finish('needs_review', null, `the model could not be reached: ${repair.error}`);
    parsed = parseTriage(repair.text);
    if (!parsed.ok) return finish('needs_review', null, `the reply was unusable twice: ${parsed.problem}`);
  }

  const triage = { ...parsed.triage, injection_detected: parsed.triage.injection_detected || looksLikeInjection(email) };
  // The model also lists the items of a complaint, where price lines would read as a new bill.
  const buying = triage.category === 'new_lead' || triage.category === 'support';
  if (buying && triage.reply_draft) triage.reply_draft = withQuote(triage.reply_draft, triage.order, options.shopInfo ?? '');
  const reasons = [
    ...(triage.confidence < minConfidence ? [`low confidence (${triage.confidence.toFixed(2)})`] : []),
    ...(email.body.length > MAX_EMAIL_CHARS ? [`long email: the AI read only the first ${MAX_EMAIL_CHARS} characters`] : []),
  ];
  if (reasons.length) return finish('needs_review', triage, reasons.join('; '));
  return finish('handled', triage);
}
