# Shop information for replies

## Why
The model was told never to state a price, so a price question only got "we will get back to you".

## Approaches
1. **One text file read with every email (chosen).** Simple and free; must stay short for a 4096-token context.
2. The model looks items up when needed: handles large catalogues, but more calls and unreliable on a small model.
3. Prices edited in the dashboard: nicest, needs a table and a page. Can follow later.

## How it works
- `shop/info.md` holds prices, shipping, care and wholesale facts, at most 1500 characters. Missing file: behaviour as
  before. Longer: the program refuses to start.
- The system prompt gets the file, and may state only what is written there, without adding up totals.
- The warning check knows the amounts written in the file. A listed amount needs no tick. Any other amount still warns.
  Discounts, refunds, percentages, "free" and approvals warn as before.

## Known limit
A listed price attached to the wrong item is not caught. A person still approves every reply.
