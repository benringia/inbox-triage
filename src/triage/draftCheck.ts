/** Things a reply should not promise on its own. English only. */
const CHECKS: [string, RegExp][] = [
  ['mentions a discount', /\bdiscount\w*/gi],
  ['mentions a refund', /\brefund\w*/gi],
  // Not "feel free" or "lead-free".
  ['mentions something free', /(?<!feel |-)\bfree\b/gi],
  ['mentions an approval', /\b(pre-)?(approved|authori[sz]ed)\b/gi],
  ['mentions a percentage', /\d+(\.\d+)?\s?%/g],
  ['mentions an amount of money', /[$£€]\s?\d[\d,.]*\d|[$£€]\s?\d|\b(USD|EUR|GBP)\s?\d[\d,.]*|\d[\d,.]*\s?(USD|EUR|GBP|dollars|euros|pounds)\b/gi],
];

const CURRENCIES: Record<string, string> = { $: 'USD', '£': 'GBP', '€': 'EUR', usd: 'USD', eur: 'EUR', gbp: 'GBP', dollars: 'USD', euros: 'EUR', pounds: 'GBP' };
const MONEY = 'mentions an amount of money';

/** "$18.00" and "18 USD" are the same amount. */
function amount(text: string): string {
  const unit = /[$£€]|usd|eur|gbp|dollars|euros|pounds/i.exec(text)![0].toLowerCase();
  return `${CURRENCIES[unit]}:${Number(/\d[\d,.]*/.exec(text)![0].replace(/,/g, '').replace(/\.$/, ''))}`;
}

const NONE: ReadonlySet<string> = new Set();

const matches = (text: string, listed: ReadonlySet<string>) =>
  CHECKS.flatMap(([warning, pattern]) =>
    [...text.matchAll(pattern)]
      .filter((m) => warning !== MONEY || !listed.has(amount(m[0])))
      .map((m) => ({ start: m.index, end: m.index + m[0].length, warning })),
  );

/** The amounts written in the shop's information, which a reply may quote without a warning. */
export function listedAmounts(info: string): Set<string> {
  const [, pattern] = CHECKS.find(([warning]) => warning === MONEY)!;
  return new Set([...info.matchAll(pattern)].map((m) => amount(m[0])));
}

export interface Risk {
  start: number;
  end: number;
  warning: string;
}

/** Warnings shown to the person approving a draft. The draft itself is left as written. */
export function checkDraft(body: string, listed: ReadonlySet<string> = NONE): string[] {
  return [...new Set(matches(body, listed).map((risk) => risk.warning))];
}

/** Where the risky words are, in reading order and never overlapping, for highlighting. */
export function findRisks(body: string, listed: ReadonlySet<string> = NONE): Risk[] {
  const all = matches(body, listed).sort((a, b) => a.start - b.start || b.end - a.end);
  return all.filter((risk, i) => all.slice(0, i).every((earlier) => earlier.end <= risk.start));
}
