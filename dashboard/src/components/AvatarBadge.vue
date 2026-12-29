<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ name: string }>();

const COLOURS = ['bg-brand-soft text-brand', 'bg-good-bg text-good', 'bg-warn-bg text-warn', 'bg-bad-bg text-bad', 'bg-ink text-white'];
const initials = computed(() => props.name.split(/\s+/).slice(0, 2).map((word) => word[0]?.toUpperCase()).join(''));
// The same person always gets the same colour.
const colour = computed(() => COLOURS[[...props.name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % COLOURS.length]);
</script>

<template>
  <span aria-hidden="true" class="avatar" :class="colour">{{ initials }}</span>
</template>
