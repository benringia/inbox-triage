/** What to say when a decision could not be confirmed: with sending on, it may have been saved and then sent. */
export const notSaved = (sending: boolean) =>
  sending
    ? 'Could not confirm your last decision. If you approved, the reply may still be sent: check the list and your Gmail Sent folder before writing again.'
    : 'Your last decision was not saved. The reply is still waiting.';

/** Cancels or settles one unsent reply, and returns what to tell the owner ('' when it worked). */
export async function settleReply(call: () => Promise<boolean>, reload: () => Promise<unknown>): Promise<string> {
  let message = '';
  try {
    if (!(await call())) message = 'That reply had already changed, so nothing was done.';
  } catch {
    message = 'Could not confirm that worked. Look at the list again in a moment.';
  }
  // A failed reload says nothing about the action itself.
  await reload().catch(() => {});
  return message;
}
