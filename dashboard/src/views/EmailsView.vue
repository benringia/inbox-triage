<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue';
import { source } from '../data/source.ts';
import type { Run } from '../data/types.ts';
import { label, verdict, type Tone } from '../describe.ts';

const runs = shallowRef<Run[]>([]);
void source.listRuns().then((list) => (runs.value = list));

const filter = ref<'all' | Tone>('all');
const FILTERS = [
  { value: 'all', text: 'All' },
  { value: 'good', text: 'Fine' },
  { value: 'warn', text: 'Needs a look' },
  { value: 'bad', text: 'AI got it wrong' },
] as const;

const all = computed(() =>
  runs.value
    .map((run) => ({ run, verdict: verdict(run) }))
    .sort((a, b) => b.run.email.receivedAt.localeCompare(a.run.email.receivedAt)),
);
const rows = computed(() => all.value.filter((row) => filter.value === 'all' || row.verdict.tone === filter.value));
const count = (value: 'all' | Tone) => all.value.filter((row) => value === 'all' || row.verdict.tone === value).length;
</script>

<template>
  <div>
    <h1 class="text-3xl leading-tight">All emails</h1>
    <p class="mt-1 text-muted">Click any email to see, step by step, what the AI did with it.</p>
    <div class="mt-5 flex flex-wrap gap-2" role="group" aria-label="Filter emails">
      <button
        v-for="option in FILTERS"
        :key="option.value"
        type="button"
        class="rounded-full border border-line px-4 py-1.5 font-semibold transition"
        :class="filter === option.value ? 'bg-ink text-white' : 'bg-white hover:border-ink'"
        :aria-pressed="filter === option.value"
        @click="filter = option.value"
      >
        {{ option.text }} ({{ count(option.value) }})
      </button>
    </div>
    <TransitionGroup name="card" tag="ul" class="relative mt-4 grid gap-2">
      <li v-for="{ run, verdict: v } in rows" :key="run.emailId">
        <RouterLink :to="`/emails/${run.emailId}`" class="card lift grid items-center gap-2 py-3! sm:grid-cols-[minmax(0,1fr)_12rem_11rem]">
          <span>
            <span class="block font-semibold">{{ run.email.subject }}</span>
            <span class="text-muted">{{ run.email.from.name ?? run.email.from.email }}</span>
          </span>
          <span class="text-muted">{{ label(run.triage?.category) }}</span>
          <span><span class="chip" :class="`chip-${v.tone}`">{{ v.text }}</span></span>
        </RouterLink>
      </li>
    </TransitionGroup>
  </div>
</template>
