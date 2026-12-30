<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue';
import AvatarBadge from '../components/AvatarBadge.vue';
import UnsentNotice from '../components/UnsentNotice.vue';
import { history, live, refreshHistory, runs, sending } from '../data/source.ts';
import { inProgress, sendStatus } from '../data/history.ts';
import type { Draft } from '../data/types.ts';

const props = defineProps<{ kind: 'approved' | 'rejected' }>();

const PAGES = {
  approved: { title: 'Sent', empty: 'Nothing here yet. Replies you approve show up here.' },
  rejected: { title: 'Rejected', empty: 'Nothing here yet. Replies you choose not to send show up here.' },
};
const page = computed(() => PAGES[props.kind]);
const intro = computed(() => {
  if (props.kind === 'rejected') return 'Replies you chose not to send. Nothing went to these people.';
  if (!live) return 'Replies you approved. This is practice, so nothing was really sent.';
  return sending.value ? 'Replies you approved, and whether Gmail took them.' : 'Replies you approved. Sending is off, so nothing goes out.';
});

const rows = computed(() => history.value.filter((draft) => draft.status === props.kind));
const emailOf = (draft: Draft) => runs.value.find((run) => run.emailId === draft.runId)?.email ?? draft.email;
const statusOf = (draft: Draft) =>
  props.kind === 'rejected' ? { text: 'Not sent', tone: 'bad' as const, busy: false } : sendStatus(draft, sending.value);

const clock = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const when = (draft: Draft) => {
  const time = draft.sentAt ?? draft.decidedAt;
  return time ? clock.format(new Date(time)) : '';
};

// While something is on its way, ask often enough to show it arriving.
let timer: ReturnType<typeof setInterval> | undefined;
const reload = () => void refreshHistory().catch(() => {});
onMounted(() => {
  reload();
  if (live) timer = setInterval(() => history.value.some(inProgress) && reload(), 5_000);
});
onBeforeUnmount(() => clearInterval(timer));
</script>

<template>
  <div>
    <h1 class="text-3xl">{{ page.title }}</h1>
    <p class="mt-1 text-muted">{{ intro }}</p>

    <UnsentNotice v-if="kind === 'approved'" />

    <TransitionGroup v-if="rows.length" name="list" tag="ul" class="relative mt-6 grid gap-3">
      <li v-for="(draft, i) in rows" :key="draft.id" class="panel rise p-4" :style="{ '--i': Math.min(i, 8) }">
        <div class="flex flex-wrap items-center gap-3">
          <AvatarBadge :name="emailOf(draft)?.from.name ?? draft.to" />
          <p class="min-w-0 flex-1">
            <span class="block truncate font-semibold" :class="{ 'line-through decoration-bad/60': kind === 'rejected' }">{{ draft.subject }}</span>
            <span class="block break-all text-sm text-muted">To {{ draft.to }}<template v-if="when(draft)">, {{ when(draft) }}</template></span>
          </p>
          <span :key="statusOf(draft).text" class="chip status" :class="[`chip-${statusOf(draft).tone}`, statusOf(draft).busy ? 'status-busy' : 'stamp']">
            <span v-if="statusOf(draft).busy" class="bob" aria-hidden="true" />
            <span v-else-if="statusOf(draft).text === 'Sent'" aria-hidden="true">✓ </span>
            {{ statusOf(draft).text }}
          </span>
        </div>
        <details class="mt-2">
          <summary class="link text-sm">Read the reply</summary>
          <p class="mt-2 whitespace-pre-line break-words leading-relaxed">{{ draft.body }}</p>
          <RouterLink :to="`/emails/${draft.runId}`" class="link mt-2 inline-block text-sm">See the email it answers</RouterLink>
        </details>
      </li>
    </TransitionGroup>
    <p v-else class="panel mt-6 p-8 text-center text-muted">{{ page.empty }}</p>
  </div>
</template>
