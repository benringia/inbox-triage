import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createProvider } from '../src/llm/index.ts';
import { loadShopInfo } from '../src/shop.ts';
import { triageEmail, type TriageRun } from '../src/triage/triage.ts';
import { scoreCase, summarize, type CaseScore, type EvalCase } from './score.ts';

try {
  process.loadEnvFile();
} catch {
  // No .env: fine for the mock provider.
}

// Options: --limit 10 (first N cases), --only lead-01,ord-02
const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};

const provider = createProvider();
const minConfidence = Number(process.env.MIN_CONFIDENCE ?? 0.7);
// Free tiers limit requests per minute; set EVAL_DELAY_MS=3000 to slow down.
const delay = Number(process.env.EVAL_DELAY_MS ?? 0);

let cases: EvalCase[] = JSON.parse(await readFile(new URL('./dataset.json', import.meta.url), 'utf8'));
const only = arg('only')?.split(',');
if (only) cases = cases.filter((c) => only.includes(c.email.id));
const limit = Number(arg('limit') ?? cases.length);
cases = cases.slice(0, limit);

console.log(`Eval: ${cases.length} cases with ${provider.name} (${provider.model})\n`);

const shopInfo = await loadShopInfo();
const runs: TriageRun[] = [];
const scores: CaseScore[] = [];
for (const testCase of cases) {
  const run = await triageEmail(testCase.email, provider, { minConfidence, shopInfo });
  const score = scoreCase(testCase, run);
  runs.push(run);
  scores.push(score);
  const misses = Object.entries(score.checks).filter(([, ok]) => !ok).map(([field]) => field);
  console.log(`${score.passed ? 'PASS' : 'FAIL'}  ${testCase.email.id.padEnd(8)} ${misses.length ? `missed: ${misses.join(', ')}` : ''}`);
  if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
}

const summary = summarize(cases, scores);
const pct = (c: { correct: number; total: number }) => `${Math.round((100 * c.correct) / c.total)}% (${c.correct}/${c.total})`;
const tokens = runs.reduce((sum, r) => sum + r.usage.inputTokens + r.usage.outputTokens, 0);
const costs = runs.map((r) => r.costUsd);
const cost = costs.includes(null) ? null : costs.reduce((a, b) => (a ?? 0) + (b ?? 0), 0);
const avgMs = Math.round(runs.reduce((sum, r) => sum + r.ms, 0) / Math.max(runs.length, 1));

console.log(`\nPassed: ${pct({ correct: summary.passed, total: summary.cases })}   Sent to a person: ${summary.needsReview}`);
console.log('\nBy field:');
for (const [field, c] of Object.entries(summary.fieldAccuracy)) console.log(`  ${field.padEnd(13)} ${pct(c)}`);
console.log('\nCategory by expected category:');
for (const [category, c] of Object.entries(summary.categoryAccuracy)) console.log(`  ${category.padEnd(13)} ${pct(c)}`);
console.log(`\nTokens: ${tokens}   Cost: ${cost === null ? 'unknown (add the price in src/llm/pricing.ts)' : `$${cost.toFixed(4)}`}   Avg time: ${avgMs} ms`);

await mkdir(new URL('./results/', import.meta.url), { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const file = new URL(`./results/${provider.name}-${provider.model.replace(/[^\w.-]/g, '_')}-${stamp}.json`, import.meta.url);
await writeFile(file, JSON.stringify({ provider: provider.name, model: provider.model, summary, tokens, cost, avgMs, scores, runs }, null, 2));
console.log(`\nSaved: ${fileURLToPath(file)}`);
