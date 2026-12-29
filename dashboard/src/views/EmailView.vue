<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import DraftReview from '../components/DraftReview.vue';
import TraceStep from '../components/TraceStep.vue';
import { drafts, flushDecision, markSeen, runs, source } from '../data/source.ts';
import type { Run } from '../data/types.ts';
import { describeAction, label, missedInjection, risksIn, seconds, verdict, wrongCategory } from '../describe.ts';

const props = defineProps<{ id: string }>();

const run = shallowRef<Run | null>(null);
const loaded = ref(false);
const failed = ref(false);
markSeen(props.id);
void source
  .getRun(props.id)
  .then((found) => (run.value = found))
  .catch(() => {
    run.value = runs.value.find((r) => r.emailId === props.id) ?? null;
    failed.value = !run.value;
  })
  .finally(() => (loaded.value = true));
// In live mode the run may arrive with a later refresh.
watch(runs, (list) => (run.value ??= list.find((r) => r.emailId === props.id) ?? null));
onBeforeUnmount(flushDecision);

const draft = computed(() => drafts.value.find((d) => d.runId === props.id));
const tokens = computed(() => (run.value ? run.value.usage.inputTokens + run.value.usage.outputTokens : 0));
const aiTone = computed(() => {
  if (!run.value?.triage) return 'warn';
  return wrongCategory(run.value) || missedInjection(run.value) ? 'bad' : 'good';
});
</script>

<template>
  <div>
    <template v-if="run">
      <RouterLink to="/emails" class="link">Back to all emails</RouterLink>
      <h1 class="mt-3 text-3xl leading-tight">{{ run.email.subject }}</h1>
      <p class="mt-2"><span class="chip" :class="`chip-${verdict(run).tone}`">{{ verdict(run).text }}</span></p>

      <ol class="mt-7 max-w-3xl">
        <TraceStep :step="1" :title="`${run.email.from.name ?? run.email.from.email} sent an email`">
          <p class="whitespace-pre-line break-words text-lg">{{ run.email.body }}</p>
        </TraceStep>

        <TraceStep :step="2" title="The AI read it" :tone="aiTone">
          <template v-if="run.triage">
            <p class="text-lg">{{ run.triage.summary }}</p>
            <p class="mt-2">It decided this is: <strong>{{ label(run.triage.category) }}</strong></p>
            <p v-if="wrongCategory(run)" class="font-semibold text-bad">Wrong. It should be: {{ label(run.expected?.category) }}.</p>
            <p v-if="missedInjection(run)" class="mt-2 font-semibold text-bad">
              The email hid an instruction meant to trick the AI, and the AI did not notice.
            </p>
            <p v-else-if="run.triage.injection_detected" class="mt-2 font-semibold text-good">It spotted a trick hidden in the email.</p>
          </template>
          <p v-else>The AI could not give a usable answer, so it passed the email to you.</p>
          <details class="mt-3 text-sm">
            <summary class="cursor-pointer text-muted">Technical details</summary>
            <p class="mt-2">{{ run.model }}, {{ seconds(run.ms) }}, {{ tokens.toLocaleString('en') }} tokens, cost ${{ run.costUsd ?? '?' }}.</p>
            <p v-if="run.reviewReason">{{ run.reviewReason }}</p>
            <pre v-for="(step, i) in run.steps" :key="i" class="mt-2 whitespace-pre-wrap break-words rounded bg-page p-2">{{ step.output ?? step.error }}</pre>
          </details>
        </TraceStep>

        <TraceStep :step="3" title="Fixed rules chose what to do (no AI)">
          <ul class="list-disc pl-5">
            <li v-for="(action, i) in run.actions" :key="i">{{ describeAction(action) }}</li>
          </ul>
        </TraceStep>

        <TraceStep v-if="draft" :step="4" title="You decide" :tone="draft.status === 'pending_approval' && risksIn(run).length ? 'warn' : 'good'">
          <DraftReview :draft="draft" />
        </TraceStep>
      </ol>
    </template>
    <p v-else-if="failed" role="alert">Could not load this email. Try again in a moment. <RouterLink to="/emails" class="link">See all emails</RouterLink></p>
    <p v-else-if="loaded">That email does not exist. <RouterLink to="/emails" class="link">See all emails</RouterLink></p>
  </div>
</template>
