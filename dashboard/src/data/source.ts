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

const deferred = createDeferred(6000, (item) => {
  waiting.value = item;
  if (item) notice.value = item.message;
});

export const decideSoon = (draftId: string, message: string, decide: () => Promise<Decision>) =>
  deferred.queue({
    key: draftId,
    message,
    commit: () =>
      void decide().then(async (result) => {
        if (!result.ok) notice.value = 'That reply had already changed, so nothing was done.';
        await refreshDrafts();
      }),
  });

export const undo = () => {
  deferred.undo();
  notice.value = 'Undone. The reply is waiting again.';
};

export const flushDecision = deferred.flush;

/** Drafts still to decide, not counting one that is inside its undo window. */
export const toApprove = computed(() =>
  drafts.value.filter((d) => d.status === 'pending_approval' && d.id !== waiting.value?.key),
);

void refreshDrafts();
