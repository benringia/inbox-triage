import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

interface Node {
  name: string;
  type: string;
  parameters: Record<string, unknown>;
}

const load = (file: string) => {
  const text = readFileSync(new URL(`../n8n/${file}`, import.meta.url), 'utf8');
  return { text, flow: JSON.parse(text) as { nodes: Node[]; connections: Record<string, { main: { node: string }[][] }> } };
};

const FILES = ['contact-form.json', 'daily-summary.json', 'gmail-intake.json'];
const typeOf = (name: string) => name.split('.').pop();

test('the workflow files hold no secrets and no Discord address', () => {
  for (const file of FILES) {
    const { text } = load(file);
    assert.doesNotMatch(text, /discord(app)?\.com\/api\/webhooks|sb_secret_|sb_publishable_|sk-ant-/i, file);
    // A secret header typed into the node would be saved in the file: it must come from an n8n credential.
    assert.doesNotMatch(text, /x-webhook-secret|x-approval-secret/i, file);
  }
});

test('every connection joins two nodes that exist', () => {
  for (const file of FILES) {
    const { flow } = load(file);
    const names = new Set(flow.nodes.map((node) => node.name));
    for (const [from, { main }] of Object.entries(flow.connections)) {
      for (const name of [from, ...main.flat().map((link) => link.node)]) assert.ok(names.has(name), `${file}: ${name}`);
    }
  }
});

test('the contact form posts to the webhook with a credential', () => {
  const { flow } = load('contact-form.json');
  assert.deepEqual(flow.nodes.map((node) => typeOf(node.type)), ['formTrigger', 'httpRequest']);
  // n8n gives an imported form a new random address unless the path is set, and the README names this one.
  assert.deepEqual(flow.nodes[0]!.parameters.options, { path: 'kiln-and-tide-contact' });
  const request = flow.nodes[1]!.parameters;
  assert.equal(request.method, 'POST');
  assert.equal(request.url, 'http://127.0.0.1:8787/webhook/message');
  assert.equal(request.genericAuthType, 'httpHeaderAuth');
});

test('the daily summary reads /summary at 9:00 and posts its message to Discord', () => {
  const { flow } = load('daily-summary.json');
  assert.deepEqual(flow.nodes.map((node) => typeOf(node.type)), ['scheduleTrigger', 'httpRequest', 'discord']);
  const [schedule, request, discord] = flow.nodes.map((node) => node.parameters);
  assert.deepEqual(schedule!.rule, { interval: [{ field: 'days', triggerAtHour: 9 }] });
  assert.equal(request!.url, 'http://127.0.0.1:8787/summary');
  assert.equal(request!.genericAuthType, 'httpHeaderAuth');
  assert.equal(discord!.authentication, 'webhook');
  assert.equal(discord!.content, '={{ $json.message }}');
});

/** Runs the request body expression the way n8n would, with a made-up Gmail trigger item. */
const gmailBody = ($json: unknown) => {
  const expression = String(load('gmail-intake.json').flow.nodes[1]!.parameters.jsonBody);
  assert.match(expression, /^=\{\{.*\}\}$/s);
  return JSON.parse(new Function('$json', `return ${expression.slice(3, -2)}`)($json) as string);
};

test('the Gmail workflow reads the inbox and posts to the webhook with a credential and retries', () => {
  const { flow } = load('gmail-intake.json');
  assert.deepEqual(flow.nodes.map((node) => typeOf(node.type)), ['gmailTrigger', 'httpRequest']);
  const [trigger, request] = flow.nodes;
  assert.equal(trigger!.parameters.simple, false);
  assert.deepEqual(trigger!.parameters.filters, { labelIds: ['INBOX'], readStatus: 'both' });
  assert.equal(request!.parameters.url, 'http://127.0.0.1:8787/webhook/message');
  assert.equal(request!.parameters.genericAuthType, 'httpHeaderAuth');
  assert.equal((request as unknown as { retryOnFail: boolean }).retryOnFail, true);
});

test('the Gmail workflow sends a message the webhook accepts', () => {
  const sent = gmailBody({
    id: '18c2f0a9b1',
    threadId: 't1',
    messageId: '<abc@mail.example>',
    subject: `Hello\r\nthere ${'s'.repeat(400)}`,
    text: `  ${'b'.repeat(9000)}  `,
    from: { value: [{ address: 'maya@cafe.com', name: 'Maya\nTorres' }] },
  });
  assert.equal(sent.messageId, '18c2f0a9b1');
  assert.equal(sent.gmailThreadId, 't1');
  assert.equal(sent.messageIdHeader, '<abc@mail.example>');
  assert.deepEqual(sent.from, { name: 'Maya Torres', email: 'maya@cafe.com' });
  assert.equal(sent.subject.length, 300);
  assert.ok(!/[\r\n]/.test(sent.subject));
  assert.equal(sent.body.length, 8000);
});

test('an email with no text or subject is still sent', () => {
  const sent = gmailBody({ id: '1', from: { value: [{ address: 'a@b.co' }] } });
  assert.equal(sent.body, '(no text in this email)');
  assert.equal(sent.subject, '');
  assert.equal(sent.from.name, '');
});
