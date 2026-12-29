<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { source } from '../data/source.ts';
import type { ScoreSet } from '../data/types.ts';

const sets = shallowRef<ScoreSet[]>([]);
void source.scores().then((list) => (sets.value = list));
const ai = computed(() => sets.value[0]);
const rules = computed(() => sets.value[1]);

const QUESTIONS: Record<string, string> = {
  category: 'Sorted the email into the right group',
  urgency: 'Judged how urgent it is',
  order_number: 'Found the order number',
  budget: 'Found the budget',
  injection: 'Handled hidden tricks correctly',
};
const WRONG: Record<string, string> = {
  category: 'wrong group',
  order_number: 'wrong order number',
  budget: 'wrong budget',
  injection: 'fooled by a trick, or saw one that was not there',
};

const pct = (correct: number, total: number) => (total ? Math.round((100 * correct) / total) : 0);
const rows = computed(() =>
  (ai.value?.fields ?? []).map((field) => {
    const other = rules.value?.fields.find((f) => f.name === field.name);
    return {
      name: QUESTIONS[field.name] ?? field.name,
      bars: [
        { who: 'AI', ...field, color: 'bg-brand' },
        ...(other ? [{ who: 'Simple rules', ...other, color: 'bg-muted' }] : []),
      ],
    };
  }),
);
</script>

<template>
  <div v-if="ai && rules">
    <h1 class="text-3xl leading-tight">Report card</h1>
    <p class="mt-1 max-w-2xl text-muted">
      We gave the AI {{ ai.total }} practice emails where we already knew the right answer. We also tried simple word-matching
      rules with no AI, to see if the AI is worth it.
    </p>

    <div class="mt-6 grid gap-4 sm:grid-cols-2">
      <div v-for="(set, i) in [ai, rules]" :key="set.model" class="card rise" :style="{ '--i': i }">
        <p class="font-semibold">{{ i ? 'Simple rules, no AI' : 'The AI' }}</p>
        <p class="font-display text-5xl font-bold" :class="i ? 'text-muted' : 'text-brand'">{{ pct(set.passed, set.total) }}%</p>
        <p class="text-muted">{{ set.passed }} of {{ set.total }} emails completely right</p>
      </div>
    </div>

    <ul class="card mt-4 grid gap-5">
      <li v-for="row in rows" :key="row.name">
        <p class="font-semibold">{{ row.name }}</p>
        <div v-for="bar in row.bars" :key="bar.who" class="mt-1 grid grid-cols-[6.5rem_minmax(0,1fr)_3rem] items-center gap-3">
          <span class="text-sm text-muted">{{ bar.who }}</span>
          <span class="h-3 overflow-hidden rounded-full bg-page">
            <span class="grow block h-full rounded-full" :class="bar.color" :style="{ width: `${pct(bar.correct, bar.total)}%` }" />
          </span>
          <span class="text-right text-sm font-semibold">{{ pct(bar.correct, bar.total) }}%</span>
        </div>
      </li>
    </ul>

    <h2 class="mt-9 text-xl">Where the AI slipped</h2>
    <ul class="mt-3 grid gap-2">
      <li v-for="miss in ai.misses" :key="miss.id">
        <RouterLink :to="`/emails/${miss.id}`" class="card lift flex flex-wrap justify-between gap-2 py-3!">
          <span class="font-semibold">{{ miss.subject }}</span>
          <span class="text-bad">{{ miss.missed.map((m) => WRONG[m] ?? m).join(', ') }}</span>
        </RouterLink>
      </li>
    </ul>
  </div>
</template>
