import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRaw } from '../src/server/mime.ts';

const mail = { to: 'maya@cafe.com', subject: 'Re: Mugs', body: 'Hi Maya,\nThanks.' };

/** Reads the message back the way a mail server would. */
const parse = (raw: string) => {
  const text = Buffer.from(raw, 'base64url').toString('utf8');
  const [head, encoded] = text.split('\r\n\r\n');
  const lines = head!.split('\r\n');
  const headers = new Map<string, string>();
  for (const line of head!.replace(/\r\n /g, ' ').split('\r\n')) {
    const at = line.indexOf(': ');
    headers.set(line.slice(0, at), line.slice(at + 2));
  }
  const subject = [...headers.get('Subject')!.matchAll(/=\?UTF-8\?B\?([^?]*)\?=/g)]
    .map((match) => Buffer.from(match[1]!, 'base64').toString('utf8'))
    .join('');
  return { headers, lines, subject, body: Buffer.from(encoded!, 'base64').toString('utf8') };
};

const PLAIN = ['MIME-Version', 'To', 'Subject', 'Content-Type', 'Content-Transfer-Encoding'];

test('writes only the expected headers, to the one address', () => {
  const { headers, subject, body } = parse(buildRaw(mail));
  assert.deepEqual([...headers.keys()], PLAIN);
  assert.equal(headers.get('To'), 'maya@cafe.com');
  assert.equal(subject, 'Re: Mugs');
  assert.equal(body, 'Hi Maya,\r\nThanks.');
});

test('a reply in a thread names the message it answers', () => {
  const { headers } = parse(buildRaw({ ...mail, messageIdHeader: '<abc@mail.example>' }));
  assert.deepEqual([...headers.keys()], [...PLAIN, 'In-Reply-To', 'References']);
  assert.equal(headers.get('In-Reply-To'), '<abc@mail.example>');
  assert.equal(headers.get('References'), '<abc@mail.example>');
});

test('a line break in the subject cannot add a header', () => {
  const { headers, subject } = parse(buildRaw({ ...mail, subject: 'Hi\r\nBcc: x@y.com' }));
  assert.deepEqual([...headers.keys()], PLAIN);
  assert.equal(subject, 'Hi\r\nBcc: x@y.com');
});

test('a long non-ASCII subject arrives intact on short lines', () => {
  const long = `Re: ${'é🙂'.repeat(100)}`;
  const { lines, subject } = parse(buildRaw({ ...mail, subject: long }));
  assert.equal(subject, long);
  for (const line of lines) assert.ok(line.length <= 76, line);
});

test('the body is encoded, whatever it says', () => {
  const { headers, body } = parse(buildRaw({ ...mail, body: 'Bcc: x@y.com\n₱500 — salamat' }));
  assert.deepEqual([...headers.keys()], PLAIN);
  assert.equal(body, 'Bcc: x@y.com\r\n₱500 — salamat');
});

test('refuses anything but one plain address and one message id', () => {
  for (const to of ['a@x.com, b@y.com', 'a@x.com\r\nBcc: b@y.com', 'Name <a@x.com>', '']) {
    assert.throws(() => buildRaw({ ...mail, to }), Error, to);
  }
  for (const messageIdHeader of ['<a@b>\r\nBcc: x@y.com', 'abc', '<a@b> <c@d>']) {
    assert.throws(() => buildRaw({ ...mail, messageIdHeader }), Error, messageIdHeader);
  }
});
