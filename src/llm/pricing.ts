import type { Usage } from './types.ts';

/**
 * US dollars per million tokens. Local and free-tier models cost nothing.
 * For paid models, copy the current prices from the provider's pricing page.
 * A model with no entry shows its cost as unknown instead of a wrong number.
 */
export const PRICES: Record<string, { input: number; output: number }> = {
  'mock:*': { input: 0, output: 0 },
  'ollama:*': { input: 0, output: 0 },
  // Free tiers. Remove these lines if you switch the key to a paid plan.
  'gemini:*': { input: 0, output: 0 },
  'groq:*': { input: 0, output: 0 },
  // 'anthropic:claude-haiku-5-5': { input: 0, output: 0 },  <- fill in from the Claude pricing page
};

export function costUsd(provider: string, model: string, usage: Usage): number | null {
  const price = PRICES[`${provider}:${model}`] ?? PRICES[`${provider}:*`];
  if (!price) return null;
  return (usage.inputTokens * price.input + usage.outputTokens * price.output) / 1_000_000;
}
