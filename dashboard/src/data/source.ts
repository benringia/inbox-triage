import { computed, ref, shallowRef } from 'vue';
import { createDeferred, type Waiting } from './deferred.ts';
import demo from './demo.json';
import { createDemoSource } from './demoSource.ts';
import { createLiveSource, SignedOut, type LoginResult } from './liveSource.ts';
import type { DataSource, Decision, DemoData, Draft, Run, Unsent } from './types.ts';
import { listed } from './shop.ts';
import { notSaved, settleReply } from './unsent.ts';

/** `npm run live`: real data through the server. Anything else is the demo. */
export const live = import.meta.env.MODE === 'live';

/** The demo needs no login. */
export const session = ref<'checking' | 'out' | 'in'>(live ? 'checking' : 'in');
/** A decision that did not go through. Stays until the person has seen it. */
export const problem = ref('');
/** The server cannot be reached. Clears by itself once it can. */
export const unreachable = ref('');

const liveSource = live ? createLiveSource((url, init) => fetch(url, init), () => (session.value = 'out')) : undefined;
export const source: DataSource = liveSource ?? createDemoSource(demo as unknown as DemoData, listed);

export const runs = shallowRef<Run[]>([]);
export const drafts = shallowRef<Draft[]>([]);
export const loaded = ref(false);

/** True when approving also sends. Only the server knows, so it is false in the demo. */
export const sending = ref(false);
export const unsent = shallowRef<Unsent[]>([]);

const refreshOutbox = async () => {
  if (!liveSource) return;
  const outbox = await liveSource.outbox();
  sending.value = outbox.sending;
  unsent.value = outbox.replies;
};

export const history = shallowRef<Draft[]>([]);
export const refreshHistory = async () => {
  history.value = await source.listHistory();
};

export const refreshDrafts = async () => {
  // The history is extra: a server too old to have it must not take the approval queue down with it.
  [drafts.value] = await Promise.all([source.listDrafts(), refreshOutbox(), refreshHistory().catch(() => {})]);
};

export const settle = async (id: string, action: 'cancel' | 'checked') => {
  const message = await settleReply(() => liveSource!.settle(id, action), () => Promise.all([refreshOutbox(), refreshHistory()]));
  // After a lost session the login screen says what happened.
  if (message && session.value === 'in') problem.value = message;
};

export const refresh = async () => {
  try {
    const [list] = await Promise.all([source.listRuns(), refreshDrafts()]);
    runs.value = list;
    loaded.value = true;
    session.value = 'in';
    unreachable.value = '';
  } catch (err) {
    if (err instanceof SignedOut) return;
    unreachable.value = 'Cannot reach the server. Is it running? (npm run serve)';
    // With no data yet there is nothing to protect behind the login screen, so show the app and its retry button.
    session.value = 'in';
  }
};

export const logIn = async (email: string, password: string): Promise<LoginResult> => {
  const result = await liveSource!.login(email, password).catch(() => 'unavailable' as const);
  if (result === 'ok') await refresh();
  return result;
};

export const logOut = async () => {
  flushDecision();
  try {
    await liveSource!.logout();
  } catch {
    problem.value = 'Could not log out, you are still signed in. Try again.';
    return;
  }
  // A reload drops every email held in memory.
  window.location.reload();
};

/** The decision that can still be undone, and the last message to announce. */
export const waiting = shallowRef<Waiting | null>(null);
export const notice = ref('');
/** Drafts to keep out of sight: waiting with Undo, or still being saved. */
export const held = shallowRef<string[]>([]);

const deferred = createDeferred((item, keys) => {
  if (item && item !== waiting.value) notice.value = item.message;
  waiting.value = item;
  held.value = keys;
});

export const decideSoon = (draftId: string, message: string, decide: () => Promise<Decision>) =>
  deferred.queue({
    key: draftId,
    message,
    commit: () =>
      decide().then(
        async (result) => {
          if (!result.ok) problem.value = 'That reply had already changed, so nothing was done.';
          // A failed reload of the list says nothing about the decision, which is already saved.
          await refreshDrafts().catch(() => {});
        },
        async () => {
          problem.value = notSaved(sending.value);
          await refreshDrafts().catch(() => {});
        },
      ),
  });

export const undo = () => {
  deferred.undo();
  notice.value = 'Undone. The reply is waiting again.';
};

export const flushDecision = deferred.flush;

/** Drafts still to decide, not counting held ones. */
export const toApprove = computed(() =>
  drafts.value.filter((d) => d.status === 'pending_approval' && !held.value.includes(d.id)),
);

/** Edits typed but not saved, so a login screen or a swapped card does not lose them. */
export const unsaved = new Map<string, { subject: string; body: string; revision: number }>();

/** Emails looked at since the page loaded. They lose their NEW label. */
export const seen = ref<string[]>([]);
export const markSeen = (id: string) => {
  if (!seen.value.includes(id)) seen.value = [...seen.value, id];
};

void refresh();
if (live) {
  // New mail arrives while the page is open.
  setInterval(() => session.value === 'in' && void refresh(), 30_000);
  // A decision is saved on Next, so closing the tab before that would drop it.
  window.addEventListener('beforeunload', (event) => waiting.value && event.preventDefault());
}
