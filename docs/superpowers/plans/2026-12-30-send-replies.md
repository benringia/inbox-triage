# Send Approved Replies Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An approved reply is sent from the owner's Gmail by n8n, at most once, only to the address shown on the approval screen.

**Architecture:** Approving queues the draft in Supabase. An n8n workflow claims queued replies from the bot (`/outbox/claim`), posts the bot-built email to the Gmail API, and reports the result. The live dashboard lists anything waiting or unconfirmed.

**Tech Stack:** TypeScript (tsx, node:test), Zod 4, Supabase REST, n8n 1.123.113, Vue 3.

**Spec:** `docs/superpowers/specs/2026-12-30-send-replies-design.md`

## Global Constraints

- Sending is off unless `SEND_SECRET` is set (16+ characters, different from `WEBHOOK_SECRET` and `APPROVAL_SECRET`). Off means today's behaviour and no `/outbox` routes.
- Send states: `queued`, `sending`, `sent`, `failed`, `checked`, `cancelled`. `null` for everything approved before this.
- 24 hours queued: `failed`. 10 minutes queued or sending: shown to the owner. At most 5 per claim.
- Header: `x-send-secret`. No new npm dependencies. No secrets in workflow files.
- A message is never lost: a bad optional thread value is dropped, the message is still triaged.
- The public demo keeps saying nothing is sent.
- Run `npm test` and `npm run typecheck` before calling a task done.
- Work on branch `send-replies`. Never push: `main` publishes the demo. Never open `.env`.
- Do not restart the owner's running servers. The new code needs the migration first (Task 8).

## Review Focus

- Two claims at once (two n8n runs): each reply goes to one of them only. Test in Task 4.
- A subject or thread value holding line breaks, or a non-ASCII subject: no added headers, text intact. Task 2.
- A result report arriving late, twice, or for a cancelled reply: state never goes backwards. Task 4.
- Sending off: approval works exactly as before and queues nothing. Task 4.
- Database down during claim or result: 502, nothing marked sent, no crash. Task 4.

---

### Task 1: Keep the thread values of a Gmail message

**Files:**
- Modify: `src/triage/schema.ts` (`EmailSchema`), `src/server/app.ts` (`MessageSchema`, `accept`), `n8n/gmail-intake.json`
- Test: `tests/server.test.ts`, `tests/workflows.test.ts`

**Interfaces:**
- Produces: `Email.gmailThreadId?: string`, `Email.messageIdHeader?: string`, stored in the run and in the pending file.

- [ ] **Step 1: Failing tests**
  - `server.test.ts`, `'keeps the thread values of a message'`: post `gmailThreadId: '18c2f0a9b1'`, `messageIdHeader: '<abc@mail.example>'`; `run.email` has both.
  - `server.test.ts`, `'drops a badly shaped thread value but keeps the message'`: post `gmailThreadId: 'a/b'`, `messageIdHeader: '<a@b>\r\nBcc: x@y.com'`; status 200, both absent from `run.email`.
  - `workflows.test.ts`, extend the Gmail body test: input `threadId: 't1'`, `messageId: '<abc@mail.example>'`; sent body has `gmailThreadId: 't1'`, `messageIdHeader: '<abc@mail.example>'`.
- [ ] **Step 2:** `npm test`. Expected: the three new assertions FAIL.
- [ ] **Step 3: Implement.** Both fields optional on `EmailSchema`. In `MessageSchema`: `gmailThreadId` matches `^[A-Za-z0-9_-]{1,100}$`, `messageIdHeader` matches `^<[^<>\s]{1,500}>$`, each `.optional().catch(undefined)`. Widen `accept`'s `Pick` to carry them. Add both to the workflow's `jsonBody` from `$json.threadId` and `$json.messageId`. Confirm in the n8n `GmailTrigger` source that with `simple: false` these are the thread id and the `Message-ID` header.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: keep the Gmail thread values with a message`

### Task 2: Build the email

**Files:**
- Create: `src/server/mime.ts`
- Test: `tests/mime.test.ts`

**Interfaces:**
- Produces: `buildRaw(mail: { to: string; subject: string; body: string; messageIdHeader?: string }): string` (base64url of the RFC 5322 message). Throws if `to` is not one valid address or `messageIdHeader` is not one `<...>` value.

- [ ] **Step 1: Failing tests** (decode the result and split headers from body)
  - header names are exactly `MIME-Version, To, Subject, Content-Type, Content-Transfer-Encoding`, plus `In-Reply-To, References` when `messageIdHeader` is given; `To` equals `to`.
  - subject `'Hi\r\nBcc: x@y.com'` adds no `Bcc` header and decodes to the same text.
  - subject `'Re: ' + 'é🙂'.repeat(100)` decodes intact, and every header line is 76 characters or fewer.
  - body with non-ASCII text and a line starting `Bcc:` decodes intact from base64.
  - `to` of `'a@x.com, b@y.com'`, `'a@x.com\r\nBcc: b@y.com'` and `'Name <a@x.com>'` each throw.
- [ ] **Step 2:** `npm test`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Validate `to` with `z.email()`. Subject always as `=?UTF-8?B?…?=` words of at most 45 source bytes, split on code points, folded with `\r\n `. Body `text/plain; charset=utf-8`, base64 wrapped at 76. Lines end `\r\n`.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: pass.
- [ ] **Step 5: Commit** `feat: build the reply email`

### Task 3: Store the send state

**Files:**
- Create: `supabase/migrations/20261230000000_draft_sending.sql`
- Modify: `src/store/drafts.ts`
- Test: `tests/drafts.test.ts`

**Interfaces:**
- Produces:

```ts
export type SendState = 'queued' | 'sending' | 'sent' | 'failed' | 'checked' | 'cancelled';
// DraftRow gains: send_state?: SendState | null; send_claimed_at?: string | null; sent_at?: string | null; decided_at?: string | null;
export interface OutboxStore {
  /** Approved drafts in these states, oldest decision first, at most 100. */
  listSend(states: SendState[]): Promise<DraftRow[]>;
  /** Changes a draft only if it is still in one of `from`. Null when it was not. */
  move(id: string, from: SendState[], changes: Partial<DraftRow>): Promise<DraftRow | null>;
}
createDraftStore(url, key): DraftStore & OutboxStore
```

- [ ] **Step 1: Failing test** with a stubbed `fetch`, as the existing store test does: `listSend(['queued'])` asks `status=eq.approved&send_state=in.(queued)&order=decided_at.asc&limit=100`; `move(ID, ['queued'], {send_state: 'sending'})` sends `PATCH id=eq.<ID>&send_state=in.(queued)` with `prefer: return=representation`, and returns null for `[]`.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.** Migration: `send_state text check (send_state in (...six states))`, `send_claimed_at timestamptz`, `sent_at timestamptz`, all nullable, no default. `decided_at` already exists. Add the four columns to `COLUMNS`. No new grants are needed. Do not apply the migration.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: pass.
- [ ] **Step 5: Commit** `feat: store the send state of a draft`

### Task 4: Queue on approval, claim and report

**Files:**
- Create: `src/server/outbox.ts`
- Modify: `src/server/app.ts`, `src/server/drafts.ts`, `src/server/api.ts`, `src/server/index.ts`, `.env.example`
- Test: `tests/outbox.test.ts`

**Interfaces:**
- Consumes: `buildRaw`, `OutboxStore`, `SendState`, `Email.gmailThreadId`, `Email.messageIdHeader` (in `row.runs.email`).
- Produces:
  - `sendSettings(env): { secret: string; onlyTo: string[] } | undefined` — throws on a short or reused secret; `onlyTo` is `SEND_ONLY_TO` split on commas, trimmed, lower case.
  - `AppOptions.sending?: { secret: string; onlyTo: string[]; store: OutboxStore }`
  - `handleDrafts(req, res, path, store, queue: boolean)`
  - `POST /outbox/claim` → `{ replies: { id: string; raw: string; threadId: string | null }[] }`
  - `POST /outbox/{uuid}/result` `{ sent: boolean }` → 200, or 409 if the state does not allow it.

- [ ] **Step 1: Failing tests** (`createApp` with a memory store that filters by state like the database does; inject `now`)
  - approving queues when sending is on; with sending off the changes have no `send_state` and `/outbox/claim` is 404.
  - rejecting and editing never set `send_state`.
  - `/outbox` answers 401 to no secret, the webhook secret and the approval secret; 405 to GET.
  - a claim returns the reply once; a second claim returns `[]`; two claims at once return it exactly once between them.
  - 6 queued → 5 claimed.
  - a row with `send_state: null` is never claimed.
  - queued more than 24 hours → not returned, state `failed`.
  - `onlyTo: ['me@test.com']`: other address → `failed`, not returned; `ME@test.com` is returned.
  - a reply whose address `buildRaw` rejects → `failed`, the others still returned.
  - `threadId` and `In-Reply-To` come from the stored email; both absent for a contact-form message.
  - result: `sending`+true → `sent`; `sending`+false → `failed`; `checked`+true → `sent`; `checked`+false, `sent`+false, `cancelled`+true → 409 and unchanged.
  - store that throws → 502.
  - `sendSettings`: undefined without the secret; throws for 15 characters and for a value equal to either other secret.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.** Claim: walk `listSend(['queued'])`; expired or not allowed → `move` to `failed`; build `raw`; `move(['queued'], {send_state:'sending', send_claimed_at})` and include it only if that returned a row; stop at 5. Claim needs no request body. `approve` adds `send_state: 'queued'` to the same `update` call when `queue` is true (`/drafts` and `/api/drafts` both). Wire `sendSettings` into `index.ts`, print `Sending on` or `Sending off`, and add `SEND_SECRET` and `SEND_ONLY_TO` to `.env.example` with one comment line each.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: pass.
- [ ] **Step 5: Commit** `feat: queue approved replies and hand them out once`

### Task 5: Owner routes for anything not sent

**Files:**
- Modify: `src/server/outbox.ts`, `src/server/api.ts`, `src/server/drafts.ts` (`view`)
- Test: `tests/outbox.test.ts`, `tests/api.test.ts`

**Interfaces:**
- Produces:
  - `GET /api/outbox` → `{ sending: boolean; replies: { id: string; to: string; subject: string; problem: 'waiting' | 'unconfirmed' }[] }`
  - `POST /api/outbox/{uuid}/cancel` (`queued` → `cancelled`), `POST /api/outbox/{uuid}/checked` (`failed`, or `sending` over 10 minutes → `checked`); 409 otherwise.
  - draft view gains `fromForm: boolean` (`run_id` starts `web-`).

- [ ] **Step 1: Failing tests**
  - both routes need the session and the `x-dashboard` header.
  - sending off: `{ sending: false, replies: [] }`.
  - queued 9 minutes: not listed; 11 minutes: `waiting`. `sending` 11 minutes and `failed`: `unconfirmed`. `sent`, `checked`, `cancelled`: not listed.
  - listing moves a 25-hour-old queued reply to `failed` and shows it `unconfirmed`.
  - cancel after a claim → 409; checked on a freshly claimed reply → 409.
  - `fromForm` is true for `web-…`, false for `msg-…`.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.** Reuse the expiry rule from Task 4. Handle these paths in `api.ts` before the GET-only check.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: pass.
- [ ] **Step 5: Commit** `feat: let the owner see and settle unsent replies`

### Task 6: Dashboard

**Files:**
- Create: `dashboard/src/components/UnsentNotice.vue`
- Modify: `dashboard/src/data/{types,liveSource,source}.ts`, `components/DraftReview.vue`, `views/ApprovalsView.vue`, `views/LoginView.vue`, `App.vue`
- Test: `tests/liveSource.test.ts`

**Interfaces:**
- Consumes: the Task 5 routes and `fromForm`.
- Produces: `LiveSource.outbox()`, `LiveSource.settle(id: string, action: 'cancel' | 'checked'): Promise<boolean>` (false on 409); `source.ts` refs `sending`, `unsent`, refreshed with the drafts.

- [ ] **Step 1: Failing tests:** `outbox()` reads `/api/outbox`; `settle('d1','cancel')` posts to `/api/outbox/d1/cancel`, true on 200, false on 409; a 401 reports signed out.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.** The demo source is unchanged. Text, when `sending` is true:

| Where | Text |
|---|---|
| Approve button | `Approve and send` |
| Held, undo still possible | `Sends after you move on.` |
| After | `Queued to send.` |
| `fromForm` | `This address was typed into the contact form. Nobody has checked it.` |
| Waiting notice | `Waiting to be sent to {to}: {subject}` with `Cancel` |
| Unconfirmed notice | `May not have been sent to {to}: {subject}. Check your Gmail Sent folder.` with `I've checked` |
| Live footer note | `Live. Approving sends the reply from your Gmail.` |
| Login page | replace `Nothing is sent from here.` with `Replies are sent only after you approve them.` |

`Don't send` and rejected text stay. With `sending` false, live text stays as today. The login page cannot know the setting, so its line is true either way. A `settle` that returns false shows `That reply had already changed, so nothing was done.` and reloads the list. The notice is a `section` with a heading, shown above the queue even when the queue is empty.
- [ ] **Step 4:** `npm test && npm run typecheck && (cd dashboard && npm run build)`. Expected: pass. `npm run build` rewrites `dashboard/dist`, which is fine.
- [ ] **Step 5: Look at it.** Run the live dashboard against a throwaway server with a memory store on a spare port, screenshot the button, the form note and both notices, then stop only the processes you started.
- [ ] **Step 6: Commit** `feat: show sending in the live dashboard`

### Task 7: The send workflow

**Files:**
- Create: `n8n/send-replies.json`
- Test: `tests/workflows.test.ts`

**Interfaces:**
- Consumes: the claim and result routes.

- [ ] **Step 1: Failing tests** (add the file to `FILES`; also forbid `x-send-secret` in workflow files)
  - node types: `scheduleTrigger` (every minute), `httpRequest` (claim), `splitOut` (`replies`), `httpRequest` (Gmail), `httpRequest` (report).
  - Gmail node: POST `https://gmail.googleapis.com/gmail/v1/users/me/messages/send`, `nodeCredentialType: 'gmailOAuth2'`, `retryOnFail` not set, `onError: 'continueRegularOutput'`; its body expression gives `{raw}` without a thread and `{raw, threadId}` with one.
  - report body expression: `{sent: true}` for `{id: 'x'}`, `{sent: false}` for `{error: {}}` and for `{}`; `retryOnFail` set.
  - settings: `saveDataSuccessExecution` and `saveDataErrorExecution` are `'none'`, `saveManualExecutions` and `saveExecutionProgress` false.
  - no node of type `gmail`.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** the workflow (`executionOrder: 'v1'`, header-auth credential for both bot calls, report URL built from the split item's `id`).
- [ ] **Step 4:** Import it into a throwaway n8n (own user folder and port, dummy credentials) and check every node opens with no error mark. Delete that folder after. `npm test`. Expected: pass.
- [ ] **Step 5: Commit** `feat: n8n workflow that sends approved replies`

### Task 8: Docs, then turn it on with the owner

**Files:**
- Modify: `README.md`, `CLAUDE.md`

- [ ] **Step 1:** README: how to turn sending on and off, the setup steps, what "may not have been sent" means. CLAUDE.md: status line and the rule, now "Nothing is sent without a person approving it." Commit `docs: sending approved replies`.
- [ ] **Step 2: Owner steps, one at a time, wait for each**
  1. Replace the Google client secret that appeared in a screenshot, and reconnect the n8n credential.
  2. Say in plain words that the migration adds three empty columns to `drafts`, wait for OK, then `npx supabase db push`.
  3. Owner adds `SEND_SECRET` and `SEND_ONLY_TO` (the address they will send the test from) to `.env`, restarts the server.
  4. Owner adds an n8n header credential `x-send-secret`, re-imports the intake workflow, imports the send workflow, picks credentials.
- [ ] **Step 3: One real test.** Owner emails the test account, approves in the live dashboard, moves on. Expected: the reply arrives once, in the same thread, within about a minute; the draft is `sent`. Only then set the workflow Active for real use.
- [ ] **Step 4:** Offer to update the portfolio write-up and the video, which both say nothing is sent.
