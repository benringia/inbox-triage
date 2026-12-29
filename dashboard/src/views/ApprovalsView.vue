<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { checkDraft } from '../../../src/triage/draftCheck.ts';
import DraftReview from '../components/DraftReview.vue';
import { drafts, flushDecision, source, toApprove } from '../data/source.ts';
import type { Run } from '../data/types.ts';

const runs = shallowRef<Run[]>([]);
void source.listRuns().then((list) => (runs.value = list));
onBeforeUnmount(flushDecision);

const skipped = ref<string[]>([]);
const risk = (subject: string, body: string) => checkDraft(`${subject}\n${body}`).length;

// Riskiest first, skipped ones last. An edited draft keeps its place, so the card does not jump away.
const queue = computed(() => {
  const rank = (d: (typeof toApprove.value)[number]) =>
    skipped.value.includes(d.id) ? -1 - skipped.value.indexOf(d.id) : d.revision > 1 ? Infinity : risk(d.subject, d.body);
  return [...toApprove.value].sort((a, b) => rank(b) - rank(a));
});

const draft = computed(() => queue.value[0]);
const email = computed(() => runs.value.find((r) => r.emailId === draft.value?.runId)?.email);
const done = computed(() => drafts.value.length - toApprove.value.length);
const percent = computed(() => (drafts.value.length ? (100 * done.value) / drafts.value.length : 0));

const skip = () => {
  if (draft.value) skipped.value = [...skipped.value.filter((id) => id !== draft.value?.id), draft.value.id];
};
const restart = () => window.location.reload();
</script>

<template>
  <div class="pb-20">
    <h1 class="text-3xl leading-tight">Should this reply be sent?</h1>
    <p class="mt-1 text-muted">Read the email, then the AI's reply. The risky ones come first.</p>

    <div class="mt-5 flex items-center gap-3">
      <div class="h-2.5 flex-1 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="Replies decided" :aria-valuenow="done" aria-valuemin="0" :aria-valuemax="drafts.length">
        <div class="h-full rounded-full bg-good transition-all duration-500" :style="{ width: `${percent}%` }" />
      </div>
      <p class="font-semibold">{{ done }} of {{ drafts.length }} done</p>
    </div>

    <Transition name="card" mode="out-in">
      <div v-if="draft" :key="draft.id" class="mt-6 grid gap-4 md:grid-cols-2">
        <section class="card bg-page!" :aria-label="'Email received'">
          <h2 class="text-lg">They wrote</h2>
          <p class="mt-2 font-semibold">{{ email?.from.name ?? draft.to }}</p>
          <p class="text-muted">{{ email?.subject }}</p>
          <p class="mt-3 whitespace-pre-line break-words text-lg leading-relaxed">{{ email?.body }}</p>
          <RouterLink :to="`/emails/${draft.runId}`" class="mt-4 inline-block underline">How did the AI get to this reply?</RouterLink>
        </section>
        <section class="card shadow-md" aria-label="Suggested reply">
          <h2 class="mb-2 text-lg">The AI wants to answer</h2>
          <DraftReview :draft="draft" />
          <button type="button" class="mt-2 text-muted underline" @click="skip">Skip for now</button>
        </section>
      </div>
      <div v-else-if="drafts.length" class="card rise mt-6 py-12 text-center">
        <p aria-hidden="true" class="text-5xl">🎉</p>
        <h2 class="mt-2 text-2xl">All done</h2>
        <p class="mt-1 text-muted">Every reply has been decided.</p>
        <button type="button" class="btn mt-4" @click="restart">Start the demo again</button>
      </div>
    </Transition>
  </div>
</template>
