import { createProvider } from '../llm/index.ts';
import { createApp } from './app.ts';

try {
  process.loadEnvFile();
} catch {
  // No .env: the settings can come from the environment.
}

const secret = process.env.WEBHOOK_SECRET ?? '';
if (secret.length < 16) {
  console.error('WEBHOOK_SECRET must be set to at least 16 characters (see .env.example).');
  process.exit(1);
}

const whole = (name: string, fallback: number): number => {
  const value = Number(process.env[name] || fallback);
  if (!Number.isInteger(value) || value < 0) {
    console.error(`${name} must be a whole number.`);
    process.exit(1);
  }
  return value;
};

const host = process.env.HOST || '127.0.0.1';
const port = whole('PORT', 8787);
const dailyCap = whole('DAILY_REQUEST_CAP', 50);
const minConfidence = Number(process.env.MIN_CONFIDENCE || 0.7);
// NaN would compare false and mark every unsure reply as handled.
if (!(minConfidence >= 0 && minConfidence <= 1)) {
  console.error('MIN_CONFIDENCE must be a number from 0 to 1, like 0.7.');
  process.exit(1);
}
const provider = createProvider();

createApp({
  provider,
  secret,
  dailyCap,
  dataDir: 'data/runs',
  minConfidence,
}).listen(port, host, () => {
  console.log(`Webhook on http://${host}:${port}/webhook/message with ${provider.name} (${provider.model}), cap ${dailyCap} a day`);
});
