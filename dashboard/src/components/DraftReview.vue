<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { checkDraft } from '../../../src/triage/draftCheck.ts';
import { decideSoon, drafts, flushDecision, refreshDrafts, source, waiting } from '../data/source.ts';
import type { Draft } from '../data/types.ts';
import HighlightedText from './HighlightedText.vue';

const props = defineProps<{ draft: Draft }>();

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
const held = computed(() => waiting.value?.key === props.draft.id);
const open = computed(() => live.value.status === 'pending_approval' && !held.value);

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
  decideSoon(id, 'Reply approved.', () => source.approve(id, revision, confirmed));
};

const reject = () => {
  const { id } = props.draft;
  decideSoon(id, 'Reply thrown away.', () => source.reject(id));
};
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
      <p class="font-semibold"><HighlightedText :text="draft.subject" /></p>
      <p class="mt-2 text-lg leading-relaxed"><HighlightedText :text="draft.body" /></p>

      <div v-if="warnings.length" class="mt-4 rounded-lg bg-warn-bg px-4 py-3 text-warn">
        <p class="font-semibold">Careful: the highlighted words make a promise.</p>
        <p>This reply mentions {{ mentioned }}. Is that really true?</p>
        <label v-if="open" class="mt-2 flex items-center gap-2 font-semibold text-ink">
          <input v-model="checked" type="checkbox" class="size-5" />
          Yes, I checked
        </label>
      </div>

      <div v-if="open" class="mt-4 flex flex-wrap gap-3">
        <button type="button" class="btn btn-primary btn-big" :disabled="warnings.length > 0 && !checked" @click="approve">Approve reply</button>
        <button type="button" class="btn btn-big" @click="startEdit">Change it</button>
        <button type="button" class="btn btn-big" @click="reject">Don't send</button>
      </div>
      <p v-else class="chip rise mt-4" :class="live.status === 'rejected' ? 'chip-bad' : 'chip-good'">
        {{ held ? 'Decided. Undo is below.' : live.status === 'approved' ? 'Approved' : 'Thrown away' }}
      </p>
    </template>
    <p role="status" class="mt-2 text-muted">{{ message }}</p>
  </div>
</template>
