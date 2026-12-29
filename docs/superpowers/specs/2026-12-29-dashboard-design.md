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
