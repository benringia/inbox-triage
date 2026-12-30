<script setup lang="ts">
import { settle, unsent } from '../data/source.ts';
</script>

<template>
  <section v-if="unsent.length" class="mt-6 rounded-xl bg-warn-bg px-4 py-3 text-warn" aria-labelledby="unsent-heading">
    <h2 id="unsent-heading" class="text-lg">Replies not sent yet</h2>
    <ul class="mt-2 grid gap-2">
      <li v-for="item in unsent" :key="item.id" class="flex flex-wrap items-center justify-between gap-3">
        <p class="min-w-0 break-words text-ink">
          <template v-if="item.problem === 'waiting'">Waiting to be sent to {{ item.to }}: {{ item.subject }}</template>
          <template v-else>May not have been sent to {{ item.to }}: {{ item.subject }}. Check your Gmail Sent folder.</template>
        </p>
        <button v-if="item.problem === 'waiting'" type="button" class="btn" @click="settle(item.id, 'cancel')">Cancel<span class="sr-only"> the reply to {{ item.to }}</span></button>
        <button v-else type="button" class="btn" @click="settle(item.id, 'checked')">I've checked<span class="sr-only"> the reply to {{ item.to }}</span></button>
      </li>
    </ul>
  </section>
</template>
