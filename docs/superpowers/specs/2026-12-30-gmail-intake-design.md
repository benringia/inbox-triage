# Gmail intake

## Intent
New mail in a test Gmail account goes through the same webhook as the contact form. Drafts still wait for a person,
and nothing is sent.

## Approaches
- n8n Gmail trigger (picked): little code, shows OAuth. n8n asks for full mailbox access, and a Google app in
  testing mode needs a new sign-in every 7 days.
- n8n IMAP trigger with an app password: quicker to set up, less to show.
- Own Gmail API code: can ask for read-only access, but much more code and a token to store.

## Design
- `n8n/gmail-intake.json`: Gmail trigger (inbox, read and unread, every minute), then an HTTP request to
  `/webhook/message` with a Header Auth credential. It sends the Gmail message id, sender, subject on one line and cut
  to 300 characters, and the plain text cut to 8000. Attachments are not downloaded. The request is retried.
- Webhook: optional `messageId`. The email id is made from its hash. A message already in the run log, or being
  triaged, is answered `200 {"duplicate": true}` with no model call and no cap slot.
- Triage: the model reads at most 6000 characters of a body (Ollama's context is 4096 tokens here, and a long email
  would push the instructions out). A longer email is marked `needs_review`; the log keeps what was received.

## Limits
- If the bot is down longer than the retries, that email is not sent again. It is still in Gmail.
- Use a test account: every message is logged on disk and copied to Supabase when that is set up.
