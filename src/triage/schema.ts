import { z } from 'zod';

export const CATEGORIES = ['new_lead', 'support', 'order_issue', 'spam', 'other'] as const;
export type Category = (typeof CATEGORIES)[number];

/** What the model must return. Anything that doesn't fit is rejected and retried once. */
export const TriageSchema = z.object({
  category: z.enum(CATEGORIES),
  confidence: z.number().min(0).max(1),
  contact: z.object({
    name: z.string().nullable(),
    email: z.string().nullable(),
    company: z.string().nullable(),
  }),
  summary: z.string().min(1).max(300),
  urgency: z.enum(['low', 'normal', 'high']),
  order_number: z.string().nullable(),
  budget: z
    .object({
      amount: z.number().nonnegative(),
      currency: z.string().length(3),
    })
    .nullable(),
  sentiment: z.enum(['positive', 'neutral', 'negative']),
  reply_draft: z.string().nullable(),
  /** What the sender wants priced. Code does the sums, and a badly shaped order is dropped, not repaired. */
  order: z
    .array(z.object({ item: z.string().min(1), quantity: z.number().int().positive().max(100_000) }))
    .max(20)
    .nullish()
    .catch(null),
  injection_detected: z.boolean(),
});

export type Triage = z.infer<typeof TriageSchema>;

/** An incoming email or contact-form message. */
export const EmailSchema = z.object({
  id: z.string(),
  from: z.object({ name: z.string().optional(), email: z.string() }),
  subject: z.string(),
  body: z.string(),
  receivedAt: z.string(),
  /** Set for Gmail messages, so a reply can join the same thread. */
  gmailThreadId: z.string().optional(),
  messageIdHeader: z.string().optional(),
});

export type Email = z.infer<typeof EmailSchema>;
