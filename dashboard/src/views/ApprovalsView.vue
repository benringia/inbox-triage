<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue';
import { checkDraft } from '../../../src/triage/draftCheck.ts';
import AvatarBadge from '../components/AvatarBadge.vue';
import DraftReview from '../components/DraftReview.vue';
import UnsentNotice from '../components/UnsentNotice.vue';
import { fly } from '../effects/fly.ts';
import { drafts, flushDecision, live, loaded, markSeen, runs, toApprove, waiting } from '../data/source.ts';
import { listed } from '../data/shop.ts';
import type { Draft } from '../data/types.ts';

onBeforeUnmount(flushDecision);

const skipped = ref<string[]>([]);
const picked = ref('');
/** Which way the card leaves: see the transitions in style.css. */
const move = ref<'swap' | 'sent' | 'binned'>('swap');

const risky = (d: Draft) => checkDraft(`${d.subject}\n${d.body}`, listed).length;
// Riskiest first, skipped ones last. An edited draft keeps its place, so the card does not jump away.
const queue = computed(() => {
  const rank = (d: Draft) => (skipped.value.includes(d.id) ? -1 - skipped.value.indexOf(d.id) : d.revision > 1 ? Infinity : risky(d));
  return [...toApprove.value].sort((a, b) => rank(b) - rank(a));
});

// The reply on screen was decided somewhere else. Say so: never slide another one under the pointer.
const lost = computed(() => Boolean(picked.value) && !drafts.value.some((d) => d.id === picked.value));
// A decided email stays on screen, with Undo, until the person presses Next.
const draft = computed(() => {
  if (lost.value) return undefined;
  return drafts.value.find((d) => d.id === waiting.value?.key) ?? queue.value.find((d) => d.id === picked.value) ?? queue.value[0];
});
const decided = computed(() => Boolean(draft.value) && draft.value?.id === waiting.value?.key);
const emailOf = (d: Draft) => runs.value.find((r) => r.emailId === d.runId)?.email ?? d.email;
const email = computed(() => draft.value && emailOf(draft.value));
const nameOf = (d: Draft) => emailOf(d)?.from.name ?? d.to;

watch(() => draft.value?.runId, (id) => id && markSeen(id), { immediate: true });
// Once a reply is on screen it stays: new mail must not swap it just before a click.
watch(() => draft.value?.id, (id) => id && (picked.value = id), { immediate: true });

const reply = useTemplateRef('reply');
const review = useTemplateRef('review');
const focusReply = () => reply.value?.focus({ preventScroll: true });
// Every new card, the first one included, takes focus so the shortcuts work straight away.
watch(reply, focusReply, { flush: 'post' });

watch(waiting, async (now) => {
  if (now) {
    move.value = now.message.includes('approved') ? 'sent' : 'binned';
    return;
  }
  // After Undo the pressed button is gone, so put focus back where the shortcuts work.
  await nextTick();
  if (document.activeElement === document.body) focusReply();
});

// Moving on is when the decision is saved, so that is when the reply visibly leaves.
const commit = () => {
  if (waiting.value) {
    const approved = waiting.value.message.includes('approved');
    fly(approved ? 'plane' : 'ball', reply.value, document.querySelector(approved ? '[data-tab="/sent"]' : '[data-tab="/rejected"]'));
  }
  flushDecision();
};
const next = () => {
  commit();
  picked.value = '';
};
const pick = (id: string) => {
  move.value = 'swap';
  commit();
  picked.value = id;
};
const skip = () => {
  const id = draft.value?.id;
  if (!id) return;
  move.value = 'swap';
  picked.value = '';
  skipped.value = [...skipped.value.filter((other) => other !== id), id];
};

// Shortcuts work only while focus is in the reply panel, so they cannot fire by accident elsewhere.
const shortcut = (event: KeyboardEvent) => {
  const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
  if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key === 'n' && decided.value) next();
  else if (key === 's' && !decided.value) skip();
  else review.value?.press(key);
};
const restart = () => window.location.reload();
</script>

<template>
  <div>
    <h1 class="text-3xl">Should this reply be sent?</h1>
    <p class="mt-1 text-muted">Read the email, then the AI's reply. The risky ones come first.</p>

    <UnsentNotice />

    <div v-if="lost" role="alert" class="panel mt-6 p-8 text-center">
      <p class="text-lg font-semibold">The reply you were looking at was decided somewhere else.</p>
      <button type="button" class="btn btn-primary mt-4" @click="next">Show the next one</button>
    </div>

    <div v-else-if="draft" class="mt-6 grid items-start gap-6 xl:grid-cols-[17rem_minmax(0,1fr)]">
      <aside class="panel hidden overflow-hidden xl:block" aria-label="Waiting replies">
        <h2 class="border-b border-line px-4 py-3">Up next</h2>
        <TransitionGroup name="list" tag="ul" class="relative max-h-[34rem] overflow-y-auto overflow-x-hidden">
          <li v-for="item in queue" :key="item.id">
            <button
              type="button"
              class="flex w-full items-center gap-3 border-l-4 px-3 py-2.5 text-left transition-colors"
              :class="item.id === draft.id ? 'border-brand bg-brand-soft' : 'border-transparent hover:bg-page'"
              :aria-current="item.id === draft.id ? 'true' : undefined"
              @click="pick(item.id)"
            >
              <AvatarBadge :name="nameOf(item)" />
              <span class="min-w-0">
                <span class="block truncate font-semibold">{{ nameOf(item) }}</span>
                <span class="block truncate text-sm text-muted">{{ item.subject }}</span>
              </span>
              <span v-if="risky(item)" class="ml-auto size-2.5 shrink-0 rounded-full bg-[#e8a400]" title="Makes a promise"><span class="sr-only">Makes a promise</span></span>
            </button>
          </li>
        </TransitionGroup>
      </aside>

      <Transition :name="move" mode="out-in">
        <div :key="draft.id" class="grid gap-4">
          <section class="panel max-w-2xl rounded-tl-sm p-5" aria-label="Email received">
            <div class="flex items-center gap-3">
              <AvatarBadge :name="nameOf(draft)" />
              <p class="min-w-0">
                <span class="block font-semibold">{{ nameOf(draft) }}</span>
                <span class="block truncate text-sm text-muted">{{ email?.subject }}</span>
              </p>
            </div>
            <p class="mt-3 whitespace-pre-line break-words text-lg leading-relaxed">{{ email?.body }}</p>
            <RouterLink :to="`/emails/${draft.runId}`" class="link mt-3 inline-block text-sm">How did the AI get to this reply?</RouterLink>
          </section>

          <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions -->
          <section ref="reply" tabindex="-1" class="panel ml-auto w-full max-w-2xl rounded-tr-sm border-brand/40 p-5 outline-none shadow-xl shadow-brand/10" aria-label="Suggested reply" @keydown="shortcut">
            <h2 class="mb-3 text-brand">The AI wants to answer</h2>
            <DraftReview ref="review" :draft="draft">
              <button type="button" class="btn btn-primary" @click="next">{{ toApprove.length ? 'Next email' : 'Finish' }}<kbd>N</kbd></button>
            </DraftReview>
            <button v-if="!decided" type="button" class="link mt-2 text-sm" @click="skip">Skip for now<kbd>S</kbd></button>
          </section>
        </div>
      </Transition>
    </div>

    <div v-else-if="drafts.length" class="panel rise mt-6 py-16 text-center">
      <p aria-hidden="true" class="stamp mx-auto grid size-20 place-items-center rounded-full bg-good-bg text-4xl text-good">✓</p>
      <h2 class="mt-4 text-2xl">All done</h2>
      <p class="mt-1 text-muted">Every reply has been decided.</p>
      <button v-if="!live" type="button" class="btn mt-5" @click="restart">Start the demo again</button>
    </div>
    <p v-else class="panel mt-6 p-8 text-center text-muted">{{ loaded ? 'No replies are waiting.' : 'Loading…' }}</p>
  </div>
</template>
