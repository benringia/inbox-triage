import { saverFromEnv } from './supabase.ts';
import { syncRuns } from './sync.ts';

try {
  process.loadEnvFile();
} catch {
  // No .env: the settings can come from the environment.
}

const save = saverFromEnv();
if (!save) {
  console.error('Set SUPABASE_URL and SUPABASE_SECRET_KEY first (see .env.example).');
  process.exit(1);
}

const { added, existing, failed, unreadable } = await syncRuns('data/runs', save);
console.log(`Added ${added}, already stored ${existing}, failed ${failed}, unreadable lines ${unreadable}`);
if (failed) process.exitCode = 1;
