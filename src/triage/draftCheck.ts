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

export interface Risk {
  start: number;
  end: number;
  warning: string;
}

/** Warnings shown to the person approving a draft. The draft itself is left as written. */
export function checkDraft(body: string): string[] {
  return CHECKS.filter(([, pattern]) => body.match(pattern)).map(([warning]) => warning);
}

/** Where the risky words are, in reading order and never overlapping, for highlighting. */
export function findRisks(body: string): Risk[] {
  const all = CHECKS.flatMap(([warning, pattern]) =>
    [...body.matchAll(pattern)].map((m) => ({ start: m.index, end: m.index + m[0].length, warning })),
  ).sort((a, b) => a.start - b.start || b.end - a.end);
  return all.filter((risk, i) => all.slice(0, i).every((earlier) => earlier.end <= risk.start));
}
