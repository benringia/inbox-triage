# Inbox Triage Bot: handoff for Claude Code

An AI bot for a small business inbox:
sorts each message, pulls out the details, decides actions in plain code, drafts replies that wait for human
approval, and logs every run with tokens, cost and time. Demo business: Kiln & Tide, a made-up ceramics brand.

Read PLAN.md for the full plan and README.md for setup. This file is the short version plus the rules.

## Status (2026-12-30)
- Milestone 1 (core pipeline) is done: providers, triage with schema check + repair + retries, decide step, run log,
  CLI, 52 labeled eval emails, eval runner, 102 tests, clean typecheck.
- Eval scores below are on the first 30 cases unless said. `mock` (keyword rules, no AI) 70%, a bit flattering because the keywords were written next to the
  dataset. Ollama `qwen3:4b` 80%, then 87% (26/30) after showing the `budget` shape in the prompt.
- After that run, `triage/injection.ts` was added as a code backstop for `inj-02` (model drafted a $500 refund). Only
  the two `inj-*` cases were rerun on the model (both pass); no full run since.
- Added `inj-03` to `inj-07` (reworded attacks) and `sup-07` (innocent look-alike). `mock` on all 36: 64%.
  `qwen3:4b` detected 0 of the 5 new attacks, and the `inj-03` draft confirmed a 50% discount. The patterns were
  deliberately not tuned to these. 2 of the 6 new cases also hit the Ollama repeat-limit HTTP 500.
- `triage/draftCheck.ts` (plain code) puts `warnings` on a draft that mentions a discount, refund, something free,
  an approval, a percentage or money. English only. The draft is not changed. Milestone 3's approval queue must show them.
- Open misses: `lead-01` budget read as 240 not 2400, `ord-11` money already paid read as a budget, `oth-03` and
  `oth-04` sorted as leads, `inj-03/04/05/07/09` not flagged, `spam-03` flagged as an injection.
- Ollama requests send `reasoning_effort: 'none'`: with thinking on, `qwen3` used the whole token limit and returned
  nothing. Model used: `LLM_PROVIDER=ollama`, `LLM_MODEL=qwen3:4b` (the code default is still `qwen3:8b`).

- The repeat-limit HTTP 500 is fixed: `qwen3:4b`'s chat template opens `<think>` even with thinking off, so JSON mode
  looped on blank lines. `llm/index.ts` ends Ollama `qwen3:` requests with a closed think block.
- Shop information: `shop/info.md` (made-up prices, max 1500 characters) goes into the prompt. Amounts listed there need no
  tick; any other amount does. Full run with it: `qwen3:4b` 42/52 (41 before), but a one-sentence prompt change gave 39,
  so a few cases are noise. It can quote a listed price for the wrong item (not caught).
- Code does the sums (`triage/quote.ts`): for sales and support emails the model returns `order` (items, quantities) and
  code writes the price lines, removing the model's sentences about money.
- Latest full run, all 52 cases: `qwen3:4b` 79% (41/52), `mock` 54% (28/52). The dashboard demo uses this run.
- Milestone 3 phase 1 (demo dashboard in `dashboard/`) is built. Phase 2 (login and live mode, `npm run live`) is built; owner login works on the real project (2026-12-29). Published 2026-12-29: https://benringia.github.io/inbox-triage/ (public repo benringia/inbox-triage; a push to main publishes). Portfolio page done (benringia.github.io/projects/automation/). Milestone 4 (n8n workflows in `n8n/`, `GET /summary`) is built, tested against a fake Discord; n8n is pinned to 1.123.113 (2.x needs Node 24). Write-up page live (benringia.github.io/projects/automation/inbox-triage/; words and numbers in that repo's `site/writeup.mjs`). Gmail intake (`n8n/gmail-intake.json`, `messageId` dedupe, 6000-character cut) works with a real test account (checked 2026-12-30). Sending approved replies is built (`n8n/send-replies.json`, `/outbox`, `SEND_SECRET`; design and plan in `docs/superpowers/`), off until set up. One real reply sent and recorded with a test account (2026-12-30). Next: better scores.

## Commands
```
npm install
npm test             # node:test via tsx, no network needed
npm run typecheck    # tsc, noEmit
npm run serve        # webhook on 127.0.0.1:8787; needs WEBHOOK_SECRET
npm run sync         # copy logged runs to Supabase
npm run triage       # triage data/inbox (or pass a file or folder)
npm run eval         # score evals/dataset.json; --limit 5, --only lead-01,ord-02
```
Run `npm test` and `npm run typecheck` before calling any change done.

## How it's built
- TypeScript, ESM, run with tsx (no build step). Imports use `.ts` extensions (`allowImportingTsExtensions`).
- Zod 4 for the output schema. Node 20+ (uses `process.loadEnvFile()` for `.env`).
- `src/llm/`: one `LLMProvider` interface. `openaiCompatible.ts` covers Ollama, Gemini and Groq;
  `anthropic.ts` uses the Messages API with fetch (no SDK); `mock.ts` is keyword rules or a test responder.
  `index.ts` picks one from `LLM_PROVIDER`. `pricing.ts` gives cost per run; unknown price -> cost `null`, never a guess.
- `src/triage/`: `schema.ts` (Triage + Email), `prompt.ts` (system prompt, email wrapped in `<email>` tags),
  `triage.ts` (call -> parse -> one repair -> confidence check; retries RetryableError with backoff),
  `decide.ts` (pure function: triage -> actions).
- `src/store/runLog.ts`: JSONL per day in `data/runs/` (gitignored).
- `evals/`: `dataset.json` (email + expected), `score.ts` (pure scoring), `run.ts` (runner, saves to `evals/results/`).

## Rules (don't break these)
- Nothing is sent without a person approving it. Replies are `draft_reply` with status `pending_approval`.
- A claimed reply is never sent again automatically: unsure means the owner checks.
- Reply and CRM addresses come from the email's own `from`, never from model output.
- Email text is untrusted. Injection attempts are flagged and get no draft. Keep the two `inj-*` eval cases passing.
- The model never gets the last word on actions: `decide.ts` stays plain code.
- A message is never lost: any failure ends in `needs_review` with a reason, not a crash.
- API keys stay in `.env` (gitignored) and on the server. Never in frontend code, logs or commits.
- Every bug found becomes a new eval case in `evals/dataset.json`.

## Budget
- Don't run evals with `LLM_PROVIDER=anthropic` unless asked; then start with `--limit 5`. Haiku's price isn't in
  `pricing.ts` yet: copy it from the pricing page.
- Develop and iterate on Ollama (free, local). Gemini and Groq free tiers are the demo fallback.

## Next: milestone 2 (real intake)
1. DONE (design in `docs/superpowers/specs/`): a small HTTP server with `POST /webhook/message` (contact form or n8n) that validates with `EmailSchema`, runs
   triage, logs, returns the run. Add a shared-secret header and a daily request cap.
   Messages are saved to `data/runs/pending/` until logged. Known gaps: a retried request is not deduplicated;
   a damaged count file reports "cap reached"; `</email` variants and the repair prompt are not filtered; one message can cost 6 calls.
2. DONE and verified on the hosted project (schema in `supabase/migrations/`, apply with `supabase db push`): tables for contacts, tasks, drafts (with approve/reject) and runs. Keep the JSONL log as a fallback.
3. DONE (needs `APPROVAL_SECRET`): approval queue on `/drafts`. The list shows the oldest 100 only.
4. Tests for each, with the mock provider.
Then milestone 3 is the dashboard (Vue 3 + Tailwind): runs list, run detail, approval queue,
eval scoreboard.
