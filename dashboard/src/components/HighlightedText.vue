<script setup lang="ts">
import { computed } from 'vue';
import { findRisks } from '../../../src/triage/draftCheck.ts';
import { listed } from '../data/shop.ts';

const props = defineProps<{ text: string }>();

const parts = computed(() => {
  const out: { text: string; warning?: string }[] = [];
  let at = 0;
  for (const risk of findRisks(props.text, listed)) {
    out.push({ text: props.text.slice(at, risk.start) }, { text: props.text.slice(risk.start, risk.end), warning: risk.warning });
    at = risk.end;
  }
  out.push({ text: props.text.slice(at) });
  return out.filter((part) => part.text);
});
</script>

<template>
  <span class="whitespace-pre-line break-words"><template v-for="(part, i) in parts" :key="i"><mark v-if="part.warning" :title="part.warning">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></span>
</template>
