# Inbox Triage Bot

An AI automation bot for a small business inbox. It sorts each message (new lead, support, order issue, spam,
other), pulls out the details, decides what to do, drafts a reply for a person to approve, sends it from Gmail once approved (off until you set it up), and logs every run with
its tokens, cost and time. The demo business is Kiln & Tide, a made-up ceramics brand.

**[Try the live demo](https://benringia.github.io/inbox-triage/)**: approve or reject the AI's replies to made-up
emails. No login, nothing is sent.

On 52 labeled emails, the local model (`qwen3:4b`) gets 79% completely right (41), against 54% for plain keyword rules
(28). The rules were written next to the first 36 emails; on the 16 added later they get 5, the model 12. The misses
are shown in the demo's report card.

The plan and milestones are in [PLAN.md](PLAN.md).

## How a message flows

```
email -> triage (one LLM call, JSON checked by a schema)
      -> bad JSON? one repair try -> still bad? -> a person
      -> low confidence? -> a person
      -> decide (plain code) -> contact, task, flag, archive, reply draft (waits for approval)
      -> run log (data/runs/*.jsonl)
```

Safety built in:
- A draft that mentions a discount, a refund, an approval, or an amount that is not in the shop file carries a warning
  for the person approving it (English wording only).
- Replies are drafts with status `pending_approval`. Nothing is sent without a person approving it.
- A reply always goes to the real sender address from the email, never an address the model wrote.
- Email text is treated as untrusted data. A message that tries to instruct the bot is flagged and gets no reply.
- Rate limits, timeouts and server errors are retried with backoff; if the model stays down, the message goes to a
  person instead of being lost.

## Shop information

Replies are written from [shop/info.md](shop/info.md): prices, shipping, lead times, care and returns (made-up examples
here). Edit the text, keep it under 1500 characters, and restart the server. The demo dashboard reads the same file
when it is built. With no file, the bot promises no prices.

For a sales or support email about an order, the model only says which items and how many. Plain code takes the prices from the `- Name: $N` lines of
the file, adds them up, removes the model's own sentences about money and writes the price lines into the draft. If an
item has no price, the draft is left as the model wrote it.

An amount listed in the file needs no tick before approving. Any other amount does, including a computed total, since
the items and quantities came from the model.

Known limits of the small local model: it can pick the wrong item or quantity (the item names are printed, so check
them), it can price a custom piece as the listed one, and it does not reliably follow rules with a condition, such as
free shipping over a certain total. Shipping is not added to the total.

## Setup

Needs Node 20 or newer.

```
npm install
copy .env.example .env      (on Mac or Linux: cp .env.example .env)
npm test
npm run triage              (runs the messages in data/inbox)
npm run eval                (scores the 52 labeled emails in evals/dataset.json)
```

Out of the box it uses `LLM_PROVIDER=mock`: keyword rules, no AI, no cost. That's the baseline the real models have
to beat. (The keywords were written next to the dataset, so the baseline is a bit flattering.)

### Free local model (Ollama)

1. Install Ollama from https://ollama.com
2. `ollama pull qwen3:8b` (or `llama3.1:8b`, `gemma3:12b`)
3. In `.env`: `LLM_PROVIDER=ollama` and, if you pulled another model, `LLM_MODEL=` its name
4. `npm run eval`

### Free tiers

- Gemini: get a key in Google AI Studio, then `LLM_PROVIDER=gemini` and `GEMINI_API_KEY=...`
- Groq: get a key at console.groq.com, then `LLM_PROVIDER=groq` and `GROQ_API_KEY=...`
- Free tiers limit requests per minute: add `EVAL_DELAY_MS=3000` to `.env` if you hit 429 errors.
- Check the model names in each provider's docs; they change often. Set `LLM_MODEL` to override the default.

### Claude

1. In the Claude Console (platform.claude.com), make a new API key just for this project. Keep auto-reload off.
2. `LLM_PROVIDER=anthropic` and `ANTHROPIC_API_KEY=...` (defaults to `claude-haiku-5-5`)
3. Add its price to `src/llm/pricing.ts` so costs show up; until then they show as unknown.
4. Test on a few cases first: `npm run eval -- --limit 5`

`.env` is in `.gitignore`. Never commit it or put a key in frontend code.

## Webhook

Set `WEBHOOK_SECRET` in `.env`, then `npm run serve`.

```
POST http://127.0.0.1:8787/webhook/message
X-Webhook-Secret: <your secret>
Content-Type: application/json

{"from": {"name": "Maya", "email": "maya@example.com"}, "subject": "Mugs", "body": "Do you sell wholesale?"}
```

Send an optional `messageId` to make retries safe: a repeat gets `200 {"duplicate": true}`. It answers `200` with the run after triage. Over the daily cap it answers `202`: the message is logged for a person
and no model is called. A `500` means it was not logged, so send it again.

Each message is saved to `data/runs/pending/` before triage. If the server stops mid-way, the next start logs it
as `needs_review`.

Do not call this from a browser form: the secret would be visible. Put n8n or your own server in between.

## n8n and the daily summary

`GET /summary` (same `X-Webhook-Secret`) counts the last 24 hours and returns the numbers and a ready message, with no
names or email text. Two n8n workflows in `n8n/` use it:

- `contact-form.json`: a contact form in n8n that sends each message to the webhook.
- `daily-summary.json`: posts the message to Discord at 9:00 every day.

1. Start the bot (`npm run serve`), then in another terminal `npx -y n8n@1.123.113` and open http://localhost:5678.
   The 1.x line runs on Node 20 and 22; n8n 2 needs Node 24.
2. For each file: new workflow, the `...` menu, Import from File.
3. In the HTTP Request node, make a **Header Auth** credential: name `X-Webhook-Secret`, value your `WEBHOOK_SECRET`.
4. In Discord: channel settings, Integrations, Webhooks, copy the link. In the Discord node, make a **Discord
   Webhook** credential with it.
5. Switch both workflows to Active. The form is at http://localhost:5678/form/kiln-and-tide-contact.

The secret and the Discord link stay in n8n, never in the files. The summary only goes out while the computer, the bot
and n8n are running.

## Gmail

`n8n/gmail-intake.json` checks a Gmail inbox every minute and sends each new message to the webhook. Use a test
account: every message is logged on disk (and copied to the database if you set one up), and n8n's Gmail sign-in asks
for full mailbox access. This workflow only reads; sending is the separate workflow below.

1. Make a new Google account for testing.
2. At console.cloud.google.com, signed in as that account: new project, enable the **Gmail API**, set up the OAuth
   consent screen as **External**, and add the test address under **Test users**.
3. Create an **OAuth client ID** of type *Web application*, with redirect URI
   `http://localhost:5678/rest/oauth2-credential/callback`.
4. In n8n: import the file. In the trigger make a **Gmail OAuth2** credential with the client ID and secret, and sign
   in with the test account. In the HTTP Request node pick your **Header Auth** credential.
5. Switch the workflow to Active.

While the Google app is in testing, the sign-in lasts 7 days: open the credential and sign in again after that. If the
bot is down longer than the retries, that email is not sent again; it is still in Gmail. The same message is never
triaged twice (`messageId`). The model reads the first 6000 characters; a longer email goes to a person.

## Sending approved replies

Off by default. With it on, approving a reply queues it, and `n8n/send-replies.json` sends it from Gmail within about a
minute. It goes only to the address shown on the approval screen, in the same thread for a Gmail message (a new email
for a contact form message). A sent email cannot be taken back, so test with your own address first.

1. Set up the database, the approval queue and Gmail (above and below).
2. `npx supabase db push` (adds three columns to `drafts`).
3. In `.env` set `SEND_SECRET` (16+ characters, different from the other secrets). While testing, also set
   `SEND_ONLY_TO` to your own address: replies to anyone else are then not sent. Restart the server.
4. In n8n: import `send-replies.json`. In both bot nodes make a **Header Auth** credential: name `X-Send-Secret`, value
   your `SEND_SECRET`. In **Send with Gmail** pick the Gmail credential. Import `gmail-intake.json` again, so new
   messages keep their thread.
5. Switch the workflow to Active.

To turn sending off, switch the workflow to Inactive, or remove `SEND_SECRET` and restart. Replies approved before
sending was on are never sent.

The live dashboard lists replies that did not go out as expected:
- **Waiting to be sent:** n8n has not collected it for 10 minutes. You can cancel it. After 24 hours it is dropped.
- **May not have been sent:** check the Gmail Sent folder. It is never sent again by itself; send it by hand if needed.

The dashboard has a **Sent** page (each approved reply and whether Gmail took it) and a **Rejected** page, both with the
latest 100 decisions.

## Approval queue

Needs the database and `APPROVAL_SECRET`. Send it as `X-Approval-Secret`.

| Request | Body |
|---|---|
| `GET /drafts` | |
| `POST /drafts/:id/approve` | `{"revision": 1}`, plus `"confirmWarnings": true` if it has warnings |
| `POST /drafts/:id/reject` | `{}` |
| `POST /drafts/:id/edit` | `{"revision": 1, "subject": "...", "body": "..."}` (either or both) |

Approving records the decision, and queues the reply if sending is on. A `409` means the draft changed or was decided, so list it again.

## Database (optional)

1. Create a free project at supabase.com.
2. `npx supabase login`, `npx supabase link --project-ref <ref>`, then `npx supabase db push`.
3. Put `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (`sb_secret_...`) in `.env`.
4. `npm run sync` sends the runs logged so far. The webhook copies new ones itself.

The JSONL log stays the main record, so the bot keeps working if the database is down or paused.

## Dashboard

A demo of the screens on made-up emails, with real `qwen3:4b` output. No server or keys needed.

```
cd dashboard
npm install
npm run dev
```

`npm run demo-data` rebuilds the demo data from the latest full eval runs (`mock` and `ollama`).

### Live mode

Your real data, behind a login. Runs on your own computer only.

1. In Supabase, under Authentication, add one user (email and password) and turn off new sign-ups.
2. In `.env`, set `SUPABASE_PUBLISHABLE_KEY` (Project Settings, API keys) and `OWNER_EMAIL` (that user), next to the
   two Supabase settings the database copy already uses.
3. Start the server with `npm run serve`, then in a second terminal:

```
cd dashboard
npm run live
```

Open the address it prints. Approving records your choice, and sends the reply if sending is on. The login lasts 8 hours, or until the
server restarts.

## Evals

`npm run eval` prints pass/fail per email, accuracy per field and per category, tokens, cost and average time, and
saves the full results to `evals/results/`. A case passes when the category, order number, budget and injection
handling are right; urgency is reported but doesn't fail a case, since it's a judgment call.

Options: `--limit 10` runs the first 10 cases, `--only lead-01,ord-02` runs just those.

To compare models, run the eval once per provider and put the numbers side by side.

## Project layout

```
src/llm/          one interface for every model: ollama, gemini, groq, anthropic, mock
src/triage/       schema, prompt, triage with retries, decide step
src/server/       webhook, daily cap, summary
n8n/              contact form and daily summary workflows
shop/             prices and shop facts the replies are written from
src/store/        run log, pending messages, database copy
supabase/         database schema
src/cli.ts        triage the messages in a file or folder
evals/            labeled dataset, scoring, eval runner
tests/            node:test, no network needed
data/inbox/       sample messages
```
