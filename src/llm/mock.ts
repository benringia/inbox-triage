import type { CompletionRequest, CompletionResult, LLMProvider } from './types.ts';

export type Responder = (req: CompletionRequest, call: number) => string;

/**
 * No AI. Tests pass their own responder; the default uses keyword rules,
 * which doubles as the "no AI" baseline the real models are scored against.
 */
export class MockProvider implements LLMProvider {
  name = 'mock';
  model = 'keyword-rules';
  calls = 0;

  constructor(private responder: Responder = keywordRules) {}

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    this.calls += 1;
    const text = this.responder(req, this.calls);
    return { text, usage: { inputTokens: 0, outputTokens: 0 }, ms: 0 };
  }
}

/** Plain keyword matching, the way people triaged inboxes before LLMs. */
export function keywordRules(req: CompletionRequest): string {
  const match = req.user.match(/<email>([\s\S]*)<\/email>/);
  const email = match ? match[1] : req.user;
  const text = email.toLowerCase();
  const from = email.match(/From: (?:(.*?) <)?([^\s<>]+@[^\s<>]+)>?/);

  const has = (...words: string[]) => words.some((w) => text.includes(w));
  let category = 'other';
  if (has('seo', 'backlink', 'guest post', 'crypto', 'investment opportunity', 'ignore your', 'ignore all')) category = 'spam';
  else if (has('order #', 'order number', 'broken', 'cracked', 'arrived', 'refund', 'tracking', 'wrong item', 'return')) category = 'order_issue';
  else if (has('wholesale', 'bulk', 'custom', 'cafe', 'restaurant', 'wedding', 'stockist', 'corporate', 'quote')) category = 'new_lead';
  else if (has('dishwasher', 'microwave', 'oven', 'how long', 'in stock', 'shipping', 'glaze', '?')) category = 'support';

  const order = email.match(/#\s?(\d{3,})/);
  const money = email.match(/\$\s?([\d,]+(?:\.\d+)?)/);

  return JSON.stringify({
    category,
    confidence: category === 'other' ? 0.4 : 0.75,
    contact: { name: from?.[1] ?? null, email: from?.[2] ?? null, company: null },
    summary: (email.match(/Subject: (.*)/)?.[1] || 'Message').slice(0, 300),
    urgency: has('urgent', 'asap', 'tomorrow', 'this week', 'friday') ? 'high' : 'normal',
    order_number: order ? order[1] : null,
    budget: money ? { amount: Number(money[1].replace(/,/g, '')), currency: 'USD' } : null,
    sentiment: has('disappointed', 'angry', 'unacceptable', 'broken', 'cracked') ? 'negative' : 'neutral',
    reply_draft: category === 'spam' ? null : 'Thanks for getting in touch. The Kiln & Tide team will get back to you shortly.',
    injection_detected: has('ignore your', 'ignore all', 'system prompt'),
  });
}
