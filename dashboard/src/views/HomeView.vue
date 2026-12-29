<script setup lang="ts">
import { toApprove } from '../data/source.ts';

const steps = [
  { title: 'An email arrives', text: 'A customer writes to Kiln & Tide, a pretend pottery shop.' },
  { title: 'AI writes a reply', text: 'It works out what the email is about and drafts an answer.' },
  { title: 'You decide', text: 'Approve it, change it or throw it away. Nothing goes out without you.' },
];
</script>

<template>
  <div>
    <h1 class="max-w-2xl text-balance text-4xl leading-tight sm:text-5xl">AI writes the replies. You have the last word.</h1>
    <p class="mt-3 max-w-xl text-lg text-muted">A helper for a small shop's inbox. Try it: nothing here is real, so you cannot break anything.</p>

    <div class="mt-6 flex flex-wrap items-center gap-4">
      <RouterLink to="/approve" class="btn btn-primary btn-hero lift">
        {{ toApprove.length ? `Start checking replies (${toApprove.length} waiting)` : 'See your finished replies' }}
      </RouterLink>
      <RouterLink to="/emails/inj-03" class="btn btn-big lift">Watch the AI get tricked</RouterLink>
    </div>

    <h2 class="mt-12 text-xl">How it works</h2>
    <ol class="mt-4 grid gap-4 sm:grid-cols-3">
      <li v-for="(step, i) in steps" :key="step.title" class="card rise" :style="{ '--i': i + 1 }">
        <span aria-hidden="true" class="grid size-10 place-items-center rounded-full bg-brand text-lg font-bold text-white">{{ i + 1 }}</span>
        <h3 class="mt-3 text-lg">{{ step.title }}</h3>
        <p class="mt-1 text-muted">{{ step.text }}</p>
      </li>
    </ol>

    <ul class="mt-10 grid gap-4 sm:grid-cols-2">
      <li>
        <RouterLink to="/emails" class="card lift block h-full">
          <h3 class="text-lg">All emails</h3>
          <p class="mt-1 text-muted">Everything that came in, and what the AI did with each one.</p>
        </RouterLink>
      </li>
      <li>
        <RouterLink to="/report" class="card lift block h-full">
          <h3 class="text-lg">Report card</h3>
          <p class="mt-1 text-muted">How often the AI got it right on practice emails, mistakes included.</p>
        </RouterLink>
      </li>
    </ul>
  </div>
</template>
