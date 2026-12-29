-- Inbox Triage storage. Paste into the Supabase SQL editor and run once. Safe to run again.
-- Only the server (secret key, role service_role) can read or write any of this.

create table if not exists public.runs (
  id text primary key,
  started_at timestamptz not null,
  status text not null check (status in ('handled', 'needs_review')),
  review_reason text,
  category text,
  run jsonb not null
);

create table if not exists public.contacts (
  email text primary key,
  name text,
  company text,
  source text,
  created_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  run_id text not null references public.runs (id) on delete cascade,
  title text not null,
  due text not null check (due in ('today', 'tomorrow', 'this_week')),
  created_at timestamptz not null default now()
);

create table if not exists public.drafts (
  id uuid primary key default gen_random_uuid(),
  run_id text not null references public.runs (id) on delete cascade,
  to_email text not null,
  subject text not null,
  body text not null,
  warnings jsonb not null default '[]',
  status text not null default 'pending_approval' check (status in ('pending_approval', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

alter table public.runs enable row level security;
alter table public.contacts enable row level security;
alter table public.tasks enable row level security;
alter table public.drafts enable row level security;

revoke all on public.runs, public.contacts, public.tasks, public.drafts from anon, authenticated;
grant select, insert, update, delete on public.runs, public.contacts, public.tasks, public.drafts to service_role;

-- One transaction for a whole run. Returns false if the run was already stored.
create or replace function public.save_run(p_run jsonb)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id text := p_run ->> 'emailId';
  v_action jsonb;
begin
  insert into public.runs (id, started_at, status, review_reason, category, run)
  values (
    v_id,
    (p_run ->> 'startedAt')::timestamptz,
    p_run ->> 'status',
    p_run ->> 'reviewReason',
    p_run -> 'triage' ->> 'category',
    p_run
  )
  on conflict (id) do nothing;

  if not found then
    return false;
  end if;

  for v_action in select * from jsonb_array_elements(p_run -> 'actions') loop
    case v_action ->> 'type'
      when 'upsert_contact' then
        insert into public.contacts as c (email, name, company, source)
        values (lower(v_action ->> 'email'), v_action ->> 'name', v_action ->> 'company', v_action ->> 'source')
        on conflict (email) do update
          set name = coalesce(excluded.name, c.name), company = coalesce(excluded.company, c.company);
      when 'create_task' then
        insert into public.tasks (run_id, title, due) values (v_id, v_action ->> 'title', v_action ->> 'due');
      when 'draft_reply' then
        insert into public.drafts (run_id, to_email, subject, body, warnings)
        values (v_id, v_action ->> 'to', v_action ->> 'subject', v_action ->> 'body',
                coalesce(v_action -> 'warnings', '[]'));
      else
        null; -- flag and archive live in the run itself
    end case;
  end loop;

  return true;
end;
$$;

revoke execute on function public.save_run(jsonb) from public, anon, authenticated;
grant execute on function public.save_run(jsonb) to service_role;
