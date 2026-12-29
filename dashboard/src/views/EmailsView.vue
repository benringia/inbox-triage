<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue';
import AvatarBadge from '../components/AvatarBadge.vue';
import { seen, source } from '../data/source.ts';
import type { Run } from '../data/types.ts';
import { newIds } from '../data/unread.ts';
import { label, verdict, type Tone } from '../describe.ts';

const runs = shallowRef<Run[]>([]);
void source.listRuns().then((list) => (runs.value = list));

const filter = ref<'all' | Tone>('all');
const search = ref('');
// Most urgent first. The louder the tab, the more it needs you; "off" and "on" are full class names for Tailwind.
const FILTERS = [
  { value: 'all', text: 'All', off: 'border-line bg-white hover:border-ink', on: 'border-ink bg-ink text-white' },
  { value: 'bad', text: '✕ AI got it wrong', off: 'border-bad bg-bad-bg text-bad hover:shadow-md', on: 'border-bad bg-bad text-white shadow-md' },
  { value: 'warn', text: '! Needs a look', off: 'border-warn/50 bg-warn-bg text-warn hover:border-warn', on: 'border-warn bg-warn text-white shadow-md' },
  { value: 'good', text: '✓ Fine', off: 'border-transparent text-muted hover:border-line', on: 'border-good bg-good text-white' },
] as const;

const all = computed(() =>
  runs.value
    .map((run) => ({ run, verdict: verdict(run) }))
    .sort((a, b) => b.run.email.receivedAt.localeCompare(a.run.email.receivedAt)),
);
const fresh = computed(() => newIds(runs.value, seen.value));
const matches = ({ email }: Run) =>
  [email.subject, email.from.name, email.from.email, email.body].join(' ').toLowerCase().includes(search.value.trim().toLowerCase());
const rows = computed(() => all.value.filter((row) => (filter.value === 'all' || row.verdict.tone === filter.value) && matches(row.run)));
const count = (value: 'all' | Tone) => all.value.filter((row) => value === 'all' || row.verdict.tone === value).length;
</script>

<template>
  <div>
    <h1 class="text-3xl">All emails</h1>
    <p class="mt-1 text-muted">Click any email to see, step by step, what the AI did with it.</p>

    <label for="search" class="sr-only">Search emails</label>
    <input id="search" v-model="search" type="search" class="field mt-5 max-w-md" placeholder="Search name, subject or words" />

    <div class="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filter emails">
      <button
        v-for="option in FILTERS"
        :key="option.value"
        type="button"
        class="rounded-lg border-[1.5px] px-3.5 py-1.5 font-semibold transition hover:-translate-y-0.5 active:scale-95"
        :class="filter === option.value ? option.on : option.off"
        :aria-pressed="filter === option.value"
        @click="filter = option.value"
      >
        {{ option.text }} ({{ count(option.value) }})
      </button>
    </div>

    <p v-if="all.length && !rows.length" class="panel mt-4 p-8 text-center text-muted">No emails match. Try other words or another filter.</p>
    <TransitionGroup v-else name="list" tag="ul" class="panel relative mt-4 divide-y divide-line overflow-hidden">
      <li v-for="{ run, verdict: v } in rows" :key="run.emailId">
        <RouterLink
          :to="`/emails/${run.emailId}`"
          class="group grid items-center gap-x-4 gap-y-1 border-l-4 border-transparent px-4 py-3 transition-colors hover:border-brand hover:bg-brand-soft sm:grid-cols-[2.5rem_minmax(0,1fr)_12rem_11rem]"
        >
          <AvatarBadge :name="run.email.from.name ?? run.email.from.email" class="transition-transform group-hover:scale-110" />
          <span class="min-w-0">
            <span class="block truncate font-semibold">
              <span v-if="fresh.has(run.emailId)" class="mr-2 rounded bg-brand px-1.5 py-0.5 text-xs font-bold text-white">NEW</span>
              {{ run.email.subject }}
            </span>
            <span class="text-muted">{{ run.email.from.name ?? run.email.from.email }}</span>
          </span>
          <span class="text-muted">{{ label(run.triage?.category) }}</span>
          <span><span class="chip" :class="`chip-${v.tone}`">{{ v.text }}</span></span>
        </RouterLink>
      </li>
    </TransitionGroup>
  </div>
</template>
