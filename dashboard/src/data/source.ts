import { computed, ref, shallowRef } from 'vue';
import { createDeferred, type Waiting } from './deferred.ts';
import demo from './demo.json';
import { createDemoSource } from './demoSource.ts';
import type { DataSource, Decision, DemoData, Draft } from './types.ts';

export const source: DataSource = createDemoSource(demo as unknown as DemoData);

export const drafts = shallowRef<Draft[]>([]);

export const refreshDrafts = async () => {
  drafts.value = await source.listDrafts();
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
      decide().then(async (result) => {
        if (!result.ok) notice.value = 'That reply had already changed, so nothing was done.';
        await refreshDrafts();
      }),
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

/** Emails looked at since the page loaded. They lose their NEW label. */
export const seen = ref<string[]>([]);
export const markSeen = (id: string) => {
  if (!seen.value.includes(id)) seen.value = [...seen.value, id];
};

void refreshDrafts();
