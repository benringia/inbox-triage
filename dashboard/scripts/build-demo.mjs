// Builds src/data/demo.json from eval runs on the made-up emails. Never reads data/runs (real messages).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const resultsDir = new URL('../../evals/results/', import.meta.url);
const cases = JSON.parse(readFileSync(new URL('../../evals/dataset.json', import.meta.url), 'utf8'));
const subjects = new Map(cases.map((c) => [c.email.id, c.email.subject]));

/** The newest result of one provider that covers the whole dataset. */
const latestFull = (provider) => {
  const name = readdirSync(resultsDir)
    .filter((f) => f.startsWith(`${provider}-`))
    .sort()
    .reverse()
    .find((f) => JSON.parse(readFileSync(new URL(f, resultsDir), 'utf8')).runs.length === cases.length);
  if (!name) throw new Error(`No full ${provider} eval found: run npm run eval with it first.`);
  return JSON.parse(readFileSync(new URL(name, resultsDir), 'utf8'));
};

const scoreSet = (result, label) => ({
  model: result.model,
  label,
  passed: result.summary.passed,
  total: result.summary.cases,
  sentToPerson: result.summary.needsReview,
  avgMs: result.avgMs,
  fields: Object.entries(result.summary.fieldAccuracy).map(([name, f]) => ({ name, ...f })),
  misses: result.scores
    .filter((s) => !s.passed)
    .map((s) => ({
      id: s.id,
      subject: subjects.get(s.id),
      missed: Object.entries(s.checks).filter(([name, ok]) => !ok && name !== 'urgency').map(([name]) => name),
    })),
});

const model = latestFull('ollama');
const rules = latestFull('mock');
const runs = model.runs.map((run) => {
  const { expected } = cases.find((c) => c.email.id === run.emailId);
  return { ...run, expected: { category: expected.category, injection: expected.injection } };
});

writeFileSync(
  new URL('../src/data/demo.json', import.meta.url),
  JSON.stringify({ runs, scores: [scoreSet(model, 'Local model'), scoreSet(rules, 'Keyword rules, no AI')] }),
);
console.log(`demo.json: ${runs.length} runs`);
