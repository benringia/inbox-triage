# Dashboard: design

Milestone 3. Approved 2026-12-29: public demo plus private live mode, live mode through the Node server.

## Intent
Portfolio reviewers can click through the bot's work from a link. The owner can log in and use it on real data.

## Approaches to live data
- **1 (chosen): through the Node server,** which checks a Supabase login. Approval rules stay in one place.
- 2: browser reads Supabase with row level security. No server, but the rules get rewritten in SQL.
- 3: Mock Service Worker fake API. Realistic, but a second copy of the server's behaviour.

## Behaviour
- `dashboard/`: Vue 3, Vite, Tailwind, TypeScript, Vue Router.
- Screens in plain words (changed after first use: "Runs / Approvals / Scores" was confusing): a welcome page behind the logo, To approve
  (one reply at a time; a decided email stays with Undo until "Next email"), All emails, Report card. Look: app shell with side menu, queue beside the reply, keyboard shortcuts, one font (Schibsted Grotesk).
- One data interface. Demo source: made-up emails with real `qwen3:4b` output, mistakes included; decisions reset on
  reload. Live source comes second.
- Keyboard usable, works on a phone, no real customer data in the build.

## Order
1. Four screens on demo data. 2. Login and live mode. 3. Publish (needs a public repo: ask first).

Look: "Trace" (each run as steps, failures in red) with risky words highlighted inside the draft, from
`docs/mockups/dashboard.html`.

## Phase 2: login and live mode (proposed 2026-12-29)

### Login: approaches
- **A (chosen): the server logs in.** The browser posts email and password to the server, which checks them with
  Supabase and sets its own `HttpOnly` cookie. No keys or tokens in page scripts, no new packages.
- B: `supabase-js` in the browser, token sent to the server. Familiar, but the token is readable by page scripts.
- C: emailed sign-in link. No password, but needs a redirect address and Supabase's mail limit is low.

### Server
- `POST /api/login`, `POST /api/logout`. Only the address in `OWNER_EMAIL` gets in, even if Supabase knows others.
- Session: a random id kept in memory, 8 hours. A server restart means logging in again.
- Cookie: `HttpOnly`, `SameSite=Strict`, `Path=/api`. Every `/api` request also needs the header `x-dashboard: 1`,
  which another website cannot send. No CORS.
- Five wrong passwords block login for 15 minutes.
- `GET /api/runs` (newest 100), `GET /api/runs/:id`, `GET /api/drafts`, `POST /api/drafts/:id/approve|reject|edit`,
  reusing the current approval rules. The existing `/drafts` routes and their secret stay as they are.
- `/api` exists only when `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_PUBLISHABLE_KEY` and `OWNER_EMAIL` are set.
- No database change.

### Dashboard
- `npm run dev` stays the demo. `npm run live` shows a login screen, then real data; Vite passes `/api` to the server.
- Live mode drops the "practice demo" wording and the Report card (its scores come from made-up emails).
- The lists reload when a page opens and every 30 seconds.
- Approving records the decision only. Nothing is sent, and the screen says so.
- The recipient address is always shown. A reply that changed or was decided elsewhere cannot be approved by accident.
- A lost session returns to the login screen, and a half-typed edit is kept. A server that is down shows a message with a retry button.

### Not in this step
Putting live mode online, sending mail, more than one user, password reset.
