-- Approval queue: keep the model's original text, and number each version of a draft.

alter table public.drafts
  add column original_subject text,
  add column original_body text,
  add column revision integer not null default 1,
  add column edited_at timestamptz,
  add column decided_at timestamptz;

-- In the database, so no caller can change the text without the revision moving.
create function public.touch_draft()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.subject is distinct from old.subject or new.body is distinct from old.body then
    new.original_subject := coalesce(old.original_subject, old.subject);
    new.original_body := coalesce(old.original_body, old.body);
    new.revision := old.revision + 1;
    new.edited_at := now();
  end if;
  if new.status is distinct from old.status then
    new.decided_at := now();
  end if;
  return new;
end;
$$;

revoke execute on function public.touch_draft() from public, anon, authenticated;

create trigger drafts_touch
  before update on public.drafts
  for each row execute function public.touch_draft();
