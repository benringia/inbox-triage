import type { Draft } from './types.ts';

export interface Status {
  text: string;
  tone: 'good' | 'warn' | 'bad';
  /** Still on its way: the screen animates it and asks again soon. */
  busy?: boolean;
}

const STATUSES: Record<NonNullable<Draft['sendState']>, Status> = {
  queued: { text: 'Waiting to send', tone: 'warn', busy: true },
  sending: { text: 'Sending', tone: 'warn', busy: true },
  sent: { text: 'Sent', tone: 'good' },
  failed: { text: 'May not have been sent', tone: 'bad' },
  checked: { text: 'Checked by you', tone: 'warn' },
  cancelled: { text: 'Cancelled', tone: 'bad' },
};

/** What happened to an approved reply. `sends` is false in the demo and when the server is not set up to send. */
export function sendStatus(draft: Draft, sends: boolean): Status {
  if (draft.sendState) return STATUSES[draft.sendState];
  return sends ? { text: 'Approved, not sent', tone: 'warn' } : { text: 'Practice: not sent', tone: 'warn' };
}

export const inProgress = (draft: Draft) => draft.sendState === 'queued' || draft.sendState === 'sending';
