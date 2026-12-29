<script setup lang="ts">
import { toApprove } from '../data/source.ts';

const steps = [
  { title: 'An email arrives', text: 'A customer writes to Kiln & Tide, a pretend pottery shop.' },
  { title: 'AI writes a reply', text: 'It works out what the email is about and drafts an answer.' },
  { title: 'You decide', text: 'Approve it, change it or throw it away. Nothing goes out without you.' },
];
</script>

<template>
  <div class="py-4 lg:py-14">
    <h1 class="rise max-w-3xl text-balance text-5xl leading-[1.05] sm:text-6xl">AI writes the replies. You have the last word.</h1>
    <p class="rise mt-5 max-w-xl text-lg text-muted" :style="{ '--i': 1 }">
      A helper for a small shop's inbox. Try it: nothing here is real, so you cannot break anything.
    </p>
    <p class="rise mt-8" :style="{ '--i': 2 }">
      <RouterLink to="/approve" class="btn btn-primary btn-hero">
        {{ toApprove.length ? `Start checking replies (${toApprove.length} waiting)` : 'See your finished replies' }}
      </RouterLink>
    </p>

    <h2 class="sr-only">How it works</h2>
    <ol class="mt-16 grid gap-8 sm:grid-cols-3 sm:gap-6">
      <li v-for="(step, i) in steps" :key="step.title" class="rise group border-t-2 border-line pt-4 transition-colors hover:border-brand" :style="{ '--i': i + 3 }">
        <h3 class="text-lg"><span class="mr-2 inline-block text-brand transition-transform group-hover:scale-130">{{ i + 1 }}</span>{{ step.title }}</h3>
        <p class="mt-1 text-muted">{{ step.text }}</p>
      </li>
    </ol>
  </div>
</template>
