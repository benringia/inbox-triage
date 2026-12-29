<script setup lang="ts">
import type { Tone } from '../describe.ts';

defineProps<{ step: number; title: string; tone?: Tone }>();

const DOTS: Record<Tone, string> = { good: 'bg-brand', warn: 'bg-warn', bad: 'bg-bad' };
const BOXES: Record<Tone, string> = { good: 'border-line', warn: 'border-warn', bad: 'border-bad' };
</script>

<template>
  <li class="rise relative grid gap-2 pb-6 pl-12" :style="{ '--i': step - 1 }">
    <span aria-hidden="true" class="absolute left-0 top-0 grid size-8 place-items-center rounded-full font-bold text-white" :class="DOTS[tone ?? 'good']">
      {{ step }}
    </span>
    <span aria-hidden="true" class="absolute bottom-0 left-[15px] top-9 w-0.5 bg-line" />
    <h2 class="pt-1 text-lg leading-tight">{{ title }}</h2>
    <div class="panel p-5 transition-shadow hover:shadow-md" :class="BOXES[tone ?? 'good']">
      <slot />
    </div>
  </li>
</template>
