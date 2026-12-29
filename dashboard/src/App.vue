<script setup lang="ts">
import { ref } from 'vue';
import { useRoute } from 'vue-router';
import { notice, toApprove, undo, waiting } from './data/source.ts';

const route = useRoute();
const main = ref<HTMLElement>();
const links = [
  { to: '/', text: 'Start here' },
  { to: '/approve', text: 'To approve' },
  { to: '/emails', text: 'All emails' },
  { to: '/report', text: 'Report card' },
];

const current = (to: string) => (to === '/' ? route.path === '/' : route.path.startsWith(to));

// Move focus to the new page, so keyboard and screen reader users are not left in the old one.
const focusPage = () => main.value?.focus({ preventScroll: true });
</script>

<template>
  <button class="btn sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2" @click="focusPage">Skip to content</button>
  <header class="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line bg-white px-4 py-3 sm:px-8">
    <p class="font-display text-lg font-bold">Inbox Triage</p>
    <nav aria-label="Main" class="grid w-full grid-cols-2 gap-1 text-center sm:flex sm:w-auto">
      <RouterLink
        v-for="link in links"
        :key="link.to"
        :to="link.to"
        class="rounded-full px-3 py-1.5 transition"
        :class="current(link.to) ? 'bg-ink font-semibold text-white' : 'hover:bg-page'"
        :aria-current="current(link.to) ? 'page' : undefined"
      >
        {{ link.text }}
        <span v-if="link.to === '/approve' && toApprove.length" :key="toApprove.length" class="rise ml-1 inline-block rounded-full bg-mark px-2 text-sm font-bold text-ink">
          {{ toApprove.length }}
        </span>
      </RouterLink>
    </nav>
    <p class="text-sm text-muted sm:ml-auto">Practice demo. Made-up emails, nothing gets sent.</p>
  </header>

  <main ref="main" tabindex="-1" class="mx-auto max-w-5xl px-4 py-8 outline-none sm:px-6">
    <RouterView v-slot="{ Component }">
      <Transition name="page" mode="out-in" @after-enter="focusPage">
        <component :is="Component" :key="route.path" />
      </Transition>
    </RouterView>
  </main>

  <p role="status" class="sr-only">{{ notice }}</p>
  <Transition name="toast">
    <div v-if="waiting" :key="waiting.key" class="fixed bottom-4 left-1/2 w-[min(92vw,26rem)] -translate-x-1/2 overflow-hidden rounded-xl bg-ink text-white shadow-xl">
      <div class="flex items-center justify-between gap-4 px-4 py-3">
        <span>{{ waiting.message }}</span>
        <button type="button" class="rounded-md border border-white px-3 py-1 font-semibold" @click="undo">Undo</button>
      </div>
      <div class="countdown h-1 bg-mark" />
    </div>
  </Transition>
</template>
