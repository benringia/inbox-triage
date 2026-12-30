<script setup lang="ts">
import { ref } from 'vue';
import { logIn } from '../data/source.ts';

const email = ref('');
const password = ref('');
const showPassword = ref(false);
const busy = ref(false);
const error = ref('');

const WHY = {
  ok: '',
  wrong: 'Wrong email or password.',
  locked: 'Too many tries. Wait 15 minutes, or restart the server.',
  unavailable: 'Cannot check the password right now. Is the server running?',
};

const submit = async () => {
  busy.value = true;
  showPassword.value = false;
  error.value = '';
  error.value = WHY[await logIn(email.value, password.value)];
  password.value = '';
  busy.value = false;
};
</script>

<template>
  <main class="grid min-h-screen place-items-center bg-rail p-4">
    <form class="panel rise grid w-full max-w-sm gap-3 p-7" @submit.prevent="submit">
      <h1 class="text-2xl">Log in to Inbox Triage</h1>
      <p class="text-muted">Your real inbox. Replies are sent only after you approve them.</p>
      <label for="email" class="mt-2 font-semibold">Email</label>
      <input id="email" v-model="email" type="email" class="field" autocomplete="username" required />
      <label for="password" class="font-semibold">Password</label>
      <div class="relative">
        <input
          id="password"
          v-model="password"
          :type="showPassword ? 'text' : 'password'"
          class="field pr-12!"
          autocomplete="current-password"
          autocapitalize="off"
          spellcheck="false"
          maxlength="200"
          aria-describedby="password-hint"
          required
        />
        <button
          type="button"
          class="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-xl text-muted transition hover:text-brand active:scale-90"
          aria-label="Show password"
          :aria-pressed="showPassword"
          :title="showPassword ? 'Hide password' : 'Show password'"
          @click="showPassword = !showPassword"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" class="size-5 fill-none stroke-current stroke-2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
            <circle cx="12" cy="12" r="3" />
            <path v-if="showPassword" d="M4 4l16 16" />
          </svg>
        </button>
      </div>
      <p id="password-hint" class="text-sm text-muted">The password of your Supabase user, not your Gmail password.</p>
      <p role="alert" class="font-semibold text-bad">{{ error }}</p>
      <button type="submit" class="btn btn-primary" :disabled="busy">{{ busy ? 'Checking…' : 'Log in' }}</button>
    </form>
  </main>
</template>
