-- Sending approved replies. Null means never queued, so nothing approved before this is ever sent.
alter table public.drafts
  add column send_state text check (send_state in ('queued', 'sending', 'sent', 'failed', 'checked', 'cancelled')),
  add column send_claimed_at timestamptz,
  add column sent_at timestamptz;
