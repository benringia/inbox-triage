/** Things a reply should not promise on its own. English only. */
const CHECKS: [string, RegExp][] = [
  ['mentions a discount', /\bdiscount/i],
  ['mentions a refund', /\brefund/i],
  // Not "feel free" or "lead-free".
  ['mentions something free', /(?<!feel |-)\bfree\b/i],
  ['mentions an approval', /\b(pre-)?(approved|authori[sz]ed)\b/i],
  ['mentions a percentage', /\d\s?%/],
  ['mentions an amount of money', /[$£€]\s?\d|\b(USD|EUR|GBP)\s?\d|\d\s?(USD|EUR|GBP|dollars|euros|pounds)\b/i],
];

/** Warnings shown to the person approving a draft. The draft itself is left as written. */
export function checkDraft(body: string): string[] {
  return CHECKS.filter(([, pattern]) => pattern.test(body)).map(([warning]) => warning);
}
