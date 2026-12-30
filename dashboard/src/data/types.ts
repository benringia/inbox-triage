import type { TriageRun } from '../../../src/triage/triage.ts';
import type { Category } from '../../../src/triage/schema.ts';

export interface Run extends TriageRun {
  /** The right answer, known only for the made-up demo emails. */
  expected?: { category: Category; injection: boolean };
}

export interface Draft {
  id: string;
  runId: string;
  to: string;
  subject: string;
  body: string;
  status: 'pending_approval' | 'approved' | 'rejected';
  revision: number;
  /** Live only: the address was typed into the contact form. */
  fromForm?: boolean;
  /** Set once decided. `sendState` is null when the reply was never queued to send. */
  decidedAt?: string | null;
  sendState?: 'queued' | 'sending' | 'sent' | 'failed' | 'checked' | 'cancelled' | null;
  sentAt?: string | null;
  /** The email being answered, sent with live drafts in case its run is not in the list. */
  email?: { from: { name?: string; email: string }; subject: string; body: string };
}

export interface ScoreSet {
  model: string;
  label: string;
  passed: number;
  total: number;
  sentToPerson: number;
  avgMs: number;
  fields: { name: string; correct: number; total: number }[];
  misses: { id: string; subject: string; missed: string[] }[];
}

export interface DemoData {
  runs: Run[];
  scores: ScoreSet[];
}

/** Why a decision was refused, matching the server's status codes. */
export type Refusal = 'not-found' | 'stale' | 'confirm-warnings' | 'empty';

export type Decision = { ok: true; draft: Draft } | { ok: false; reason: Refusal };

/** A reply that is taking long, or may not have gone out. */
export interface Unsent {
  id: string;
  to: string;
  subject: string;
  problem: 'waiting' | 'unconfirmed';
}

export interface Outbox {
  /** False when the server is not set up to send. */
  sending: boolean;
  replies: Unsent[];
}

/** What the screens need. The demo implements it in the browser; live mode will call the server. */
export interface DataSource {
  listRuns(): Promise<Run[]>;
  getRun(id: string): Promise<Run | null>;
  listDrafts(): Promise<Draft[]>;
  /** Approved and rejected replies, newest decision first. */
  listHistory(): Promise<Draft[]>;
  approve(id: string, revision: number, confirmWarnings: boolean): Promise<Decision>;
  reject(id: string): Promise<Decision>;
  edit(id: string, revision: number, changes: { subject: string; body: string }): Promise<Decision>;
  scores(): Promise<ScoreSet[]>;
}
