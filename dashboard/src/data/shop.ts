import info from '../../../shop/info.md?raw';
import { listedAmounts } from '../../../src/triage/draftCheck.ts';

/** The amounts in the shop's own information: a reply that quotes one needs no tick. */
export const listed = listedAmounts(info);
