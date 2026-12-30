# Code does the sums

## Why
The small local model adds up orders wrongly (90 plates and 90 bowls came out as $2,160 instead of $4,680). The draft
asks for a tick, but the person has to redo the sum.

## Approaches
- A. Add code's price lines and keep the model's text. A wrong total could sit right above the right one.
- B. Add code's price lines and delete the model's sentences that contain money. **Chosen (Ben).**
- C. Keep the draft and only warn that a sum is wrong. Every one is fixed by hand.

## Design
- With shop information, the model also returns `order`: `[{"item": "Mug", "quantity": 20}]` or `null`.
- Code reads prices from the `- Name: $N` lines of `shop/info.md`. Item names match without case or a final "s".
- Only sales and support emails are priced: the model also lists the items of a complaint.
- When every item has a price, code removes the sentences of the draft that contain money and appends one line per
  item, the total before shipping and, from the wholesale minimum up, a line saying the team sends a quote.
- When any item has no price, or the order is missing or badly shaped, the draft stays as the model wrote it.
- A computed total is not a listed amount, so it still needs a tick: the items and quantities came from the model.

## Limits
- The model can pick the wrong item or quantity. The item names are printed, so the person can see it.
- A custom version of a listed item can be priced as the listed one.
- Shipping is not added.
