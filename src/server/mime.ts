import { z } from 'zod';

const Address = z.email().max(254);
const MESSAGE_ID = /^<[^<>\s]{1,500}>$/;

const base64 = (text: string) => Buffer.from(text, 'utf8').toString('base64');

/** Header text as encoded words, so it can hold any character and never start a new header. */
function encodeHeader(text: string): string {
  const chunks = [''];
  // 39 bytes make 52 base64 characters: with "Subject: " the line stays under 76.
  for (const char of text) {
    if (Buffer.byteLength(chunks.at(-1)! + char) > 39) chunks.push('');
    chunks[chunks.length - 1] += char;
  }
  return chunks.map((chunk) => `=?UTF-8?B?${base64(chunk)}?=`).join('\r\n ');
}

export interface Mail {
  to: string;
  subject: string;
  body: string;
  /** The Message-ID of the email being answered. */
  messageIdHeader?: string;
}

/** A whole plain-text email, base64url as the Gmail API takes it. Gmail fills in From. */
export function buildRaw({ to, subject, body, messageIdHeader }: Mail): string {
  if (!Address.safeParse(to).success) throw new Error('not one plain email address');
  if (messageIdHeader !== undefined && !MESSAGE_ID.test(messageIdHeader)) throw new Error('not a message id');
  const headers = [
    'MIME-Version: 1.0',
    `To: ${to}`,
    `Subject: ${encodeHeader(subject)}`,
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    ...(messageIdHeader ? [`In-Reply-To: ${messageIdHeader}`, `References: ${messageIdHeader}`] : []),
  ];
  const lines = base64(body.replace(/\r?\n/g, '\r\n')).match(/.{1,76}/g) ?? [];
  return Buffer.from([...headers, '', ...lines].join('\r\n'), 'utf8').toString('base64url');
}
