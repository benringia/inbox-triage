# Supabase storage: design

Milestone 2, step 2. Approved 2026-12-29 with option A, file first.

## Approaches
- **A (chosen): JSONL log first, then copy to Supabase.** A database outage never affects callers; the copy can lag.
- B: Supabase first, file as fallback. One source of truth, but slower and with more failure paths.

## Behaviour
- The migration in `supabase/migrations/` creates `runs`, `contacts`, `tasks`, `drafts` and `save_run(p_run jsonb)`.
- `save_run` writes all four in one transaction. A run id already stored is left alone, so resending is safe.
- Row level security on, no policies. Only `service_role` has grants.
- Drafts start as `pending_approval`.
- The server copies each run after logging it, without making the caller wait. A failure is printed, nothing more.
- `npm run sync` (also run at server start) resends every logged run.
- Settings: `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (`sb_secret_...`), both or neither. Plain `fetch`, `apikey`
  header. `https` only, except localhost.

Not in this step: approve, edit and reject endpoints.
