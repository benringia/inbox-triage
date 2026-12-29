# n8n and the daily summary: design

Milestone 4. Approved 2026-12-29.

## Intent
Show the bot inside a no-code tool that clients ask for: a contact form in n8n feeds the webhook, and a daily Discord
message says what came in. Nothing new can send a reply to a customer.

## Approaches to the summary
- **A (chosen): the server counts.** `GET /summary` in plain, tested code. n8n only schedules and posts.
- B: an n8n code node reads Supabase. n8n would hold the database secret key, and the logic would be untested.
- C: our own timer, no n8n for the summary. Less to run, but shows less of what the milestone is for.

## Behaviour
- `GET /summary` needs `X-Webhook-Secret`. It reads the run log (no database needed) for the 24 hours before now.
- It returns `counts` and a ready `message`. Numbers only: no name, address, subject or body.
- A message logged twice counts once, as its latest run. "Replies drafted" is what the model wrote, not what is
  still waiting: approval status lives in the database.
- `n8n/contact-form.json`: n8n's own form, then a POST to the webhook. `n8n/daily-summary.json`: 9:00 every day,
  `GET /summary`, post to Discord.
- Secrets and the Discord link live in n8n credentials, never in the files.

## Limits
- The summary goes out only if the computer, the server and n8n are running at 9:00. A client would need hosting.
- The form is local (`localhost:5678`). A public form needs n8n hosted and protection against spam.
