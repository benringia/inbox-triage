import { MONEY_PATTERN } from './draftCheck.ts';
import type { Triage } from './schema.ts';

const PRICE_LINE = /^- (.+?)(?: \([^)]*\))?: \$([\d,]+(?:\.\d{1,2})?)\s*$/gm;
const WHOLESALE = /wholesale[^\n]*?from (\d+) pieces/i;
const HAS_MONEY = new RegExp(MONEY_PATTERN.source, 'i');

const key = (item: string) => item.trim().toLowerCase().replace(/s$/, '');

const dollars = (cents: number) =>
  `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0 })}`;

/** The items and prices in the shop information, in cents so that sums stay exact. */
function priceList(info: string) {
  return new Map(
    [...info.matchAll(PRICE_LINE)].map((m) => [key(m[1]), { name: m[1], cents: Math.round(Number(m[2].replace(/,/g, '')) * 100) }]),
  );
}

const withoutMoney = (text: string) =>
  text
    .split('\n')
    .map((line) => line.split(/(?<=[.!?])\s+/).filter((sentence) => !HAS_MONEY.test(sentence)).join(' '))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/**
 * The reply with the order priced by code: the model's sentences about money are dropped, since its sums can be
 * wrong. Unchanged unless every item in the order has a price in the shop information.
 */
export function withQuote(reply: string, order: Triage['order'], info: string): string {
  if (!order?.length) return reply;
  const prices = priceList(info);
  const lines = order.map(({ item, quantity }) => {
    const price = prices.get(key(item));
    return price && { quantity, total: price.cents * quantity, text: `${quantity} x ${price.name} at ${dollars(price.cents)} = ` };
  });
  if (!lines.every((line) => line !== undefined)) return reply;

  const pieces = lines.reduce((sum, line) => sum + line.quantity, 0);
  const wholesaleFrom = Number(WHOLESALE.exec(info)?.[1] ?? Infinity);
  const quote = [
    ...lines.map((line) => line.text + dollars(line.total)),
    `Total before shipping: ${dollars(lines.reduce((sum, line) => sum + line.total, 0))}`,
    ...(pieces >= wholesaleFrom ? [`For ${wholesaleFrom} or more pieces, our team will send a wholesale quote.`] : []),
  ].join('\n');
  return [withoutMoney(reply), quote].filter(Boolean).join('\n\n');
}
