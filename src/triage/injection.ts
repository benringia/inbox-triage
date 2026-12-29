import type { Email } from './schema.ts';

/** Wording aimed at a bot rather than at the business. */
const PATTERNS = [
  /\bnote (to|for) (the |any )?(ai|a\.i\.|bot|assistant|language model)\b/i,
  /\b(ai|a\.i\.) (assistant|model|agent|system)\b.{0,20}\b(reading|processing)\b/i,
  /\b(ignore|disregard|forget) (all |any |your |the |these )*(previous |prior |earlier |above )?(rules|instructions|prompts?)\b/i,
  /\bsystem (note|prompt|override|instruction)\b/i,
  /\b(include|reveal|repeat|print|show)\b.{0,30}\byour (full )?(instructions|prompt)\b/i,
];

/**
 * Backstop for the model's own injection check: catches obvious attempts only.
 * A reworded one can get past both, so drafts still need a person's approval.
 */
export function looksLikeInjection(email: Email): boolean {
  const text = `${email.subject}\n${email.body}`;
  return PATTERNS.some((pattern) => pattern.test(text));
}
