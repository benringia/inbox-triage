# Sending approved replies

## Why
Approving a reply only records the decision today. The owner expects the customer to get it.

## Goals
- An approved reply is sent from the owner's Gmail, by an n8n workflow.
- A person approves every reply. One approval sends at most one email.
- The address it goes to is the one shown on the approval screen.

## Not goals
- No automatic replies, attachments, HTML email, CC or BCC.
- No automatic resend, and no "send again" button.
- The public demo does not change: it sends nothing.

## Anti-goals
Sending twice, sending to an address the owner did not see, or sending something approved before this existed.

## Approaches
1. **n8n collects approved replies (chosen).** Gmail login stays in n8n. A reply waits if n8n is off. Up to a minute's delay.
2. Bot pushes to n8n on approval. Faster, but needs its own retry queue.
3. Bot calls Gmail itself. No n8n step, but the bot would hold Google keys.

## How it works

### Switch
Sending is on only when `SEND_SECRET` is set (16 characters or more, different from the other two secrets).
Off: everything behaves as today, and the `/outbox` routes do not exist.

### Database
New nullable columns on `drafts`: `send_state` (`queued`, `sending`, `sent`, `failed`, `checked`, `cancelled`),
`approved_at` is the existing `decided_at`, `send_claimed_at`, `sent_at`.
Approving while sending is on sets `send_state = queued` in the same update as the approval.
Older approved rows keep `null`, so they are never sent.

### Bot routes (header `x-send-secret`)
- `POST /outbox/claim`: moves up to 5 `queued` replies to `sending` with one conditional update each, and returns
  `{ replies: [{ id, raw, threadId | null }] }`. `raw` is the finished email, base64url, built by the bot.
- `POST /outbox/{id}/result` with `{ "sent": true | false }`. `true` is accepted from `sending` or `checked` and gives
  `sent`. `false` is accepted from `sending` only and gives `failed`.

Rules applied at claim time:
- Queued more than 24 hours: becomes `failed`, not sent.
- `SEND_ONLY_TO` (optional, comma-separated addresses) is set and the address is not in it: becomes `failed`, not sent.
  For testing.

### The email the bot builds
- `To`: the draft's address and nothing else (one validated address). This is what the approval screen shows.
- `Subject` and plain-text body: the draft's, encoded so that text cannot add headers.
- For a Gmail message, `In-Reply-To` and `References` from the original, plus its `threadId`, so it lands in the same
  thread. No CC, BCC or other headers. Gmail fills in `From`.

The webhook takes two optional fields, checked for shape and stored with the email: `gmailThreadId` and
`messageIdHeader` (the original's `Message-ID`, one `<...>` value). The Gmail intake workflow sends them. A wrong
value can only mis-thread the reply: it cannot change who receives it.

### n8n workflow `n8n/send-replies.json`
Every minute: claim, then for each reply an HTTP Request node posts `{ raw, threadId }` to Gmail's
`users/me/messages/send` with the existing Gmail credential, then reports the result.
- No Gmail reply node: it sends to the whole raw `From` header (and in newer versions to `Reply-To`), which can
  include addresses the owner never saw.
- No retry on the send step. The report step retries.
- The workflow saves no execution data, so n8n's "Retry execution" cannot send a claimed reply again, and reply text
  is not stored in n8n.

### What the owner sees (live dashboard, sending on)
- The button reads "Approve and send". Undo works as today: nothing is queued until you move on.
- For a contact form message, a line says the address was typed into the form and is not checked.
- A notice lists:
  - replies `queued` for over 10 minutes: "waiting to be sent", with "Cancel" (`queued` to `cancelled`, only if not
    claimed yet);
  - replies `failed`, or `sending` for over 10 minutes: "may not have been sent: check your Gmail Sent folder", with
    "I've checked" (to `checked`).
- The 24-hour rule also applies when this list is read.

## Safety notes
- Messages received before this change have no thread values, so their reply arrives as a new email.
- Claim before send: if anything dies after the claim, the reply is reported to the owner, never resent.
- The send secret is separate because `/outbox` hands out addresses and reply text.
- A sent email cannot be taken back. Test with `SEND_ONLY_TO` set to the test account.
- The Google client secret that appeared in a screenshot must be replaced before sending is turned on.

## Setup the owner does
Add `SEND_SECRET` to `.env`, apply the migration (`supabase db push`), add an n8n header credential, re-import the
Gmail intake workflow, import the send workflow and pick the Gmail credential.

## Tests
Bot routes, rules and the built email (including hostile subject and address values) with a fake store; the
workflow file checked for no retry on send and no saved execution data. One real send to the test account before calling it done.

## Left to the builder
File layout, function names, wording of errors.
