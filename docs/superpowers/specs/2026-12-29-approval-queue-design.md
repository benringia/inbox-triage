# Approval queue: design

Milestone 2, step 3. Approved 2026-12-29 with option A.

## Approaches
- **A (chosen): Supabase only.** The queue reads and updates `drafts`. One source of truth; no approving while the
  database is down.
- B: local files too. Works offline, but two copies could disagree about what was approved.

## Behaviour
- `GET /drafts`, `POST /drafts/:id/approve`, `/reject`, `/edit`. Nothing is sent; approving records a decision.
- `X-Approval-Secret` header. `APPROVAL_SECRET` has at least 16 characters and differs from `WEBHOOK_SECRET`.
  Without it the draft routes do not exist (`404`).
- A draft is decided once (`409` after that). Only pending drafts can be edited.
- Each draft has a `revision`. Approve and edit must name the revision the person saw (`409` if it changed).
- Warnings are worked out from the current subject and body. Approving a draft with warnings needs
  `"confirmWarnings": true` (`422` otherwise).
- An edit keeps the model's original text. The recipient cannot be edited.
- `503` when Supabase is not configured, `502` when it cannot be reached.
