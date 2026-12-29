const TWO_DAYS = 2 * 24 * 60 * 60 * 1000;

interface Mail {
  emailId: string;
  email: { receivedAt: string };
}

/** Counted back from the latest email, not from today, so the demo's fixed dates do not all go stale. */
export function newIds(mails: Mail[], seen: string[]): Set<string> {
  const time = (mail: Mail) => Date.parse(mail.email.receivedAt);
  const latest = Math.max(...mails.map(time));
  return new Set(mails.filter((mail) => latest - time(mail) <= TWO_DAYS && !seen.includes(mail.emailId)).map((mail) => mail.emailId));
}
