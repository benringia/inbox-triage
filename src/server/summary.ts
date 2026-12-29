import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TriageRun } from '../triage/triage.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

const readDay = (dir: string, day: Date): Promise<string> =>
  readFile(join(dir, `${day.toISOString().slice(0, 10)}.jsonl`), 'utf8').catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return '';
    throw err;
  });

const parseLine = (line: string): TriageRun[] => {
  try {
    const run = JSON.parse(line) as TriageRun | null;
    return run?.emailId ? [run] : [];
  } catch {
    return [];
  }
};

/** The logged runs that could fall in the 24 hours before `now`: yesterday's file and today's. */
export async function readRuns(dir: string, now: Date): Promise<TriageRun[]> {
  const days = [new Date(now.getTime() - DAY_MS), now];
  const texts = await Promise.all(days.map((day) => readDay(dir, day)));
  return texts.join('\n').split('\n').flatMap(parseLine);
}

const many = (count: number, one: string, more = `${one}s`) => `${count} ${count === 1 ? one : more}`;

/** Counts only, so no name, address or email text ever leaves in the daily message. */
export function summarize(runs: TriageRun[], now: Date) {
  const since = now.getTime() - DAY_MS;
  const recent = runs.filter((run) => {
    const at = Date.parse(run.startedAt);
    return at >= since && at <= now.getTime();
  });
  // A retried or recovered message is logged again: its last line wins.
  const latest = [...new Map(recent.map((run) => [run.emailId, run])).values()];
  const count = (matches: (run: TriageRun) => boolean) => latest.filter(matches).length;

  const counts = {
    emails: latest.length,
    newLeads: count((run) => run.triage?.category === 'new_lead'),
    orderIssues: count((run) => run.triage?.category === 'order_issue'),
    spam: count((run) => run.triage?.category === 'spam'),
    urgent: count((run) => run.triage?.urgency === 'high' && run.triage.category !== 'spam'),
    repliesDrafted: count((run) => run.actions.some((action) => action.type === 'draft_reply')),
    needYou: count((run) => run.status === 'needs_review'),
    suspicious: count((run) => run.triage?.injection_detected === true),
  };

  const title = 'Inbox Triage, last 24 hours:';
  if (!counts.emails) return { counts, message: `${title} no new emails.` };

  const kinds = [
    many(counts.newLeads, 'new lead'),
    many(counts.orderIssues, 'order issue'),
    `${counts.spam} spam`,
  ];
  const work = [
    `${counts.urgent} urgent`,
    many(counts.repliesDrafted, 'reply drafted', 'replies drafted'),
    `${counts.needYou} ${counts.needYou === 1 ? 'needs' : 'need'} you`,
    ...(counts.suspicious ? [`${counts.suspicious} ${counts.suspicious === 1 ? 'looks' : 'look'} like a trick`] : []),
  ];
  return { counts, message: `${title} ${many(counts.emails, 'email')}. ${kinds.join(', ')}. ${work.join(', ')}.` };
}
