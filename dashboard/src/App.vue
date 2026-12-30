<script setup lang="ts">
import { computed, ref } from 'vue';
import LoginView from './views/LoginView.vue';
import { useRoute } from 'vue-router';
import { drafts, live, logOut, notice, problem, refresh, sending, session, unreachable, toApprove } from './data/source.ts';

const route = useRoute();
const main = ref<HTMLElement>();
// The report card scores made-up emails, so it belongs to the demo only.
const links = [
  { to: '/approve', text: 'To approve', icon: 'M4 12.5l5 5L20 6.5' },
  { to: '/emails', text: 'All emails', icon: 'M4 6h16v12H4zM4 7l8 6 8-6' },
  ...(live ? [] : [{ to: '/report', text: 'Report card', icon: 'M5 20V10M12 20V4M19 20v-7' }]),
];
const note = computed(() => {
  if (!live) return 'Practice demo. Made-up emails, nothing gets sent.';
  return sending.value ? 'Live. Approving sends the reply from your Gmail.' : 'Live. Approving records your choice; nothing is sent.';
});
const active = computed(() => links.findIndex((link) => route.path.startsWith(link.to)));
const done = computed(() => drafts.value.length - toApprove.value.length);
// The ring's circle has a circumference of 100, so the dash length is the percentage.
const percent = computed(() => (drafts.value.length ? (100 * done.value) / drafts.value.length : 0));

// Move focus to the new page, so keyboard and screen reader users are not left in the old one.
const focusPage = () => {
  // A page that has already placed focus inside itself keeps it.
  if (!main.value?.contains(document.activeElement)) main.value?.focus({ preventScroll: true });
};
</script>

<template>
  <button class="btn sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-20" @click="focusPage">Skip to content</button>

  <p v-if="session === 'checking'" class="p-8 text-muted">Loading…</p>
  <LoginView v-else-if="session === 'out'" />

  <div v-else class="min-h-screen lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
    <header class="bg-rail text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:p-4">
      <RouterLink to="/" class="flex items-center gap-2.5 px-4 py-3 text-lg font-bold lg:px-2">
        <img src="/favicon.svg" alt="" class="size-8" />
        Inbox Triage
      </RouterLink>

      <nav aria-label="Main" class="fixed inset-x-0 bottom-0 z-10 bg-rail px-2 py-2 lg:static lg:mt-4 lg:p-0">
        <div class="relative grid lg:grid-cols-1" :class="links.length === 3 ? 'grid-cols-3' : 'grid-cols-2'">
          <span
            v-show="active >= 0"
            aria-hidden="true"
            class="absolute left-0 top-0 h-full translate-x-[calc(var(--i)*100%)] rounded-xl bg-white/15 transition-transform duration-300 ease-out-soft lg:h-12 lg:w-full lg:translate-x-0 lg:translate-y-[calc(var(--i)*100%)]"
            :class="links.length === 3 ? 'w-1/3' : 'w-1/2'"
            :style="{ '--i': active }"
          />
          <RouterLink
            v-for="(link, i) in links"
            :key="link.to"
            :to="link.to"
            class="group relative flex h-12 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-1 text-sm font-semibold transition-colors lg:justify-start lg:gap-2 lg:px-3 lg:text-base"
            :class="active === i ? 'text-white' : 'text-white/65 hover:text-white'"
            :aria-current="active === i ? 'page' : undefined"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" class="hidden size-5 fill-none stroke-current stroke-2 transition-transform group-hover:scale-120 sm:block" stroke-linecap="round" stroke-linejoin="round"><path :d="link.icon" /></svg>
            {{ link.text }}
            <span v-if="link.to === '/approve' && toApprove.length" :key="toApprove.length" class="pop rounded-md bg-mark px-1.5 text-sm font-bold text-ink lg:ml-auto">
              {{ toApprove.length }}
            </span>
          </RouterLink>
        </div>
      </nav>

      <div class="mt-auto hidden lg:block">
        <div v-if="drafts.length" class="flex items-center gap-3 px-2">
          <svg aria-hidden="true" viewBox="0 0 36 36" class="size-12 -rotate-90 fill-none stroke-4">
            <circle cx="18" cy="18" r="15.915" class="stroke-white/15" />
            <circle cx="18" cy="18" r="15.915" class="stroke-mark transition-all duration-700" :stroke-dasharray="`${percent} 100`" />
          </svg>
          <p class="text-sm text-white/75"><strong class="block text-base text-white">{{ done }} of {{ drafts.length }}</strong> replies decided</p>
        </div>
        <p class="mt-4 px-2 text-sm text-white/60">{{ note }}</p>
        <button v-if="live" type="button" class="mt-3 px-2 text-sm font-semibold text-white underline" @click="logOut">Log out</button>
      </div>
    </header>

    <main ref="main" tabindex="-1" class="mx-auto w-full max-w-6xl px-4 pb-28 pt-6 outline-none sm:px-8 lg:pb-10 lg:pt-9">
      <div v-if="problem" role="alert" class="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-bad-bg px-4 py-3 text-bad">
        <p class="font-semibold">{{ problem }}</p>
        <button type="button" class="link" @click="problem = ''">OK</button>
      </div>
      <div v-if="unreachable" role="alert" class="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-bad-bg px-4 py-3 text-bad">
        <p class="font-semibold">{{ unreachable }}</p>
        <button type="button" class="link" @click="refresh()">Try again</button>
      </div>
      <RouterView v-slot="{ Component }">
        <Transition name="page" mode="out-in" @after-enter="focusPage">
          <component :is="Component" :key="route.path" />
        </Transition>
      </RouterView>
      <p class="mt-8 text-sm text-muted lg:hidden">
        {{ note }}
        <button v-if="live" type="button" class="link ml-2" @click="logOut">Log out</button>
      </p>
    </main>
  </div>

  <p role="status" class="sr-only">{{ notice }}</p>
</template>
