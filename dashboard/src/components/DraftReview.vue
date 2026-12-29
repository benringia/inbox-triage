<script setup lang="ts">
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue';
import { checkDraft } from '../../../src/triage/draftCheck.ts';
import { decideSoon, drafts, flushDecision, refreshDrafts, held, source, undo, waiting } from '../data/source.ts';
import type { Draft } from '../data/types.ts';
import HighlightedText from './HighlightedText.vue';

const props = defineProps<{ draft: Draft }>();

const APPROVED = 'Reply approved.';
const REJECTED = 'Reply thrown away.';

const uid = useId();
const editing = ref(false);
const subject = ref('');
const body = ref('');
const checked = ref(false);
const message = ref('');

const warnings = computed(() => checkDraft(`${props.draft.subject}\n${props.draft.body}`));
// Each warning reads "mentions ...", so say the verb once for the whole list.
const mentioned = computed(() => new Intl.ListFormat('en').format(warnings.value.map((w) => w.replace(/^mentions /, ''))));
// The newest copy, so a decision made elsewhere shows here too.
const live = computed(() => drafts.value.find((d) => d.id === props.draft.id) ?? props.draft);
const undoable = computed(() => waiting.value?.key === props.draft.id);
const open = computed(() => live.value.status === 'pending_approval' && !held.value.includes(props.draft.id));

const outcome = computed(() => {
  if (undoable.value) return waiting.value?.message === REJECTED ? 'rejected' : 'approved';
  return live.value.status === 'pending_approval' ? 'saving' : live.value.status;
});
const outcomeText = { approved: '✓ Reply approved', rejected: '✕ Reply thrown away', saving: 'Saving…' };

// The clicked button is gone, so move focus to what comes next.
const result = useTemplateRef('result');
watch(undoable, async (now) => {
  if (!now) return;
  await nextTick();
  result.value?.querySelector('button')?.focus();
});

const startEdit = () => {
  flushDecision();
  subject.value = props.draft.subject;
  body.value = props.draft.body;
  message.value = '';
  editing.value = true;
};

const save = async () => {
  const result = await source.edit(props.draft.id, props.draft.revision, { subject: subject.value, body: body.value });
  message.value = result.ok ? 'Saved. It still needs your approval.' : 'Not saved: the subject and reply cannot be empty.';
  await refreshDrafts();
  if (!result.ok) return;
  editing.value = false;
  checked.value = false;
};

const approve = () => {
  const { id, revision } = props.draft;
  const confirmed = checked.value;
  decideSoon(id, APPROVED, () => source.approve(id, revision, confirmed));
};

const reject = () => {
  const { id } = props.draft;
  decideSoon(id, REJECTED, () => source.reject(id));
};

// Keyboard shortcuts, sent from the approval screen.
const press = (key: string) => {
  if (editing.value) return;
  if (key === 'u' && undoable.value) undo();
  if (!open.value) return;
  if (key === 'a' && (!warnings.value.length || checked.value)) approve();
  if (key === 'd') reject();
};
defineExpose({ press });
</script>

<template>
  <div>
    <form v-if="editing" class="rise grid gap-3" @submit.prevent="save">
      <label :for="`${uid}-subject`" class="font-semibold">Subject</label>
      <input :id="`${uid}-subject`" v-model="subject" class="field" maxlength="500" required />
      <label :for="`${uid}-body`" class="font-semibold">Reply</label>
      <textarea :id="`${uid}-body`" v-model="body" class="field" rows="7" maxlength="10000" required />
      <div class="flex flex-wrap gap-3">
        <button type="submit" class="btn btn-primary">Save changes</button>
        <button type="button" class="btn" @click="editing = false">Cancel</button>
      </div>
    </form>

    <template v-else>
      <p class="font-bold"><HighlightedText :text="draft.subject" /></p>
      <p class="mt-2 text-lg leading-relaxed"><HighlightedText :text="draft.body" /></p>

      <div v-if="warnings.length" class="mt-4 rounded-xl bg-warn-bg px-4 py-3 text-warn">
        <p class="font-semibold">Careful: the highlighted words make a promise.</p>
        <p>This reply mentions {{ mentioned }}. Is that really true?</p>
        <label v-if="open" class="mt-2 flex items-center gap-2 font-semibold text-ink">
          <input v-model="checked" type="checkbox" class="size-5" />
          Yes, I checked
        </label>
      </div>

      <div v-if="open" class="mt-4 flex flex-wrap gap-3">
        <button type="button" class="btn btn-primary" :class="{ pop: checked }" :disabled="warnings.length > 0 && !checked" :title="warnings.length && !checked ? 'Tick Yes, I checked first' : undefined" @click="approve">Approve reply<kbd>A</kbd></button>
        <button type="button" class="btn" @click="startEdit">Change it</button>
        <button type="button" class="btn" @click="reject">Don't send<kbd>D</kbd></button>
      </div>
      <div v-else ref="result" class="rise mt-4">
        <p class="chip stamp px-4! py-1.5! text-lg!" :class="outcome === 'rejected' ? 'chip-bad' : 'chip-good'">{{ outcomeText[outcome] }}</p>
        <div v-if="undoable" class="mt-4 flex flex-wrap items-center gap-4">
          <slot />
          <button type="button" class="btn" @click="undo">Undo<kbd>U</kbd></button>
        </div>
      </div>
    </template>
    <p role="status" class="mt-2 text-muted">{{ message }}</p>
  </div>
</template>
