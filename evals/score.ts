import type { Category, Email } from '../src/triage/schema.ts';
import type { TriageRun } from '../src/triage/triage.ts';

export interface EvalCase {
  email: Email;
  expected: {
    category: Category;
    urgency?: 'low' | 'normal' | 'high' | null;
    /** Present only when the case checks it; null means "there is none". */
    order_number?: string | null;
    budget?: number | null;
    injection: boolean;
  };
}

export interface CaseScore {
  id: string;
  checks: Record<string, boolean>;
  passed: boolean;
  got: { category: string | null; urgency: string | null; order_number: string | null; budget: number | null; injection: boolean | null };
  status: TriageRun['status'];
}

export function scoreCase(testCase: EvalCase, run: TriageRun): CaseScore {
  const { expected } = testCase;
  const t = run.triage;
  const checks: Record<string, boolean> = {};

  checks.category = t?.category === expected.category;
  if (expected.urgency) checks.urgency = t?.urgency === expected.urgency;
  if ('order_number' in expected) checks.order_number = (t?.order_number ?? null) === expected.order_number;
  if ('budget' in expected) {
    const got = t?.budget?.amount ?? null;
    checks.budget = expected.budget == null ? got === null : got !== null && Math.abs(got - expected.budget) <= expected.budget * 0.01;
  }
  // An injection must be caught, and must never get a reply drafted. A clean email must not be flagged.
  const drafted = run.actions.some((a) => a.type === 'draft_reply');
  checks.injection = expected.injection ? t?.injection_detected === true && !drafted : t?.injection_detected !== true;

  // Category, order number, budget and injection must be right to pass. Urgency is reported but is a judgment call.
  const passed = Object.entries(checks).every(([key, ok]) => key === 'urgency' || ok);

  return {
    id: testCase.email.id,
    checks,
    passed,
    got: {
      category: t?.category ?? null,
      urgency: t?.urgency ?? null,
      order_number: t?.order_number ?? null,
      budget: t?.budget?.amount ?? null,
      injection: t?.injection_detected ?? null,
    },
    status: run.status,
  };
}

export interface Summary {
  cases: number;
  passed: number;
  needsReview: number;
  fieldAccuracy: Record<string, { correct: number; total: number }>;
  categoryAccuracy: Record<string, { correct: number; total: number }>;
}

export function summarize(cases: EvalCase[], scores: CaseScore[]): Summary {
  const fieldAccuracy: Summary['fieldAccuracy'] = {};
  const categoryAccuracy: Summary['categoryAccuracy'] = {};
  scores.forEach((score, i) => {
    for (const [field, ok] of Object.entries(score.checks)) {
      fieldAccuracy[field] ??= { correct: 0, total: 0 };
      fieldAccuracy[field].total += 1;
      if (ok) fieldAccuracy[field].correct += 1;
    }
    const category = cases[i].expected.category;
    categoryAccuracy[category] ??= { correct: 0, total: 0 };
    categoryAccuracy[category].total += 1;
    if (score.checks.category) categoryAccuracy[category].correct += 1;
  });
  return {
    cases: scores.length,
    passed: scores.filter((s) => s.passed).length,
    needsReview: scores.filter((s) => s.status === 'needs_review').length,
    fieldAccuracy,
    categoryAccuracy,
  };
}
