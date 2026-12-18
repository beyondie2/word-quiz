import fs from 'fs';
import dotenv from 'dotenv';
import Anthropic from '@anthropic-ai/sdk';

const raw = fs.readFileSync('.env');
const text = raw.toString('utf8');
const line = text.split(/\n/).find((item) => item.startsWith('ANTHROPIC_API_KEY=')) || '';
const value = line.slice('ANTHROPIC_API_KEY='.length).replace(/\r$/, '');
dotenv.config();
const env = process.env.ANTHROPIC_API_KEY || '';

console.log(JSON.stringify({
  valueLength: value.length,
  envLength: env.length,
  same: value === env,
  hasQuote: value.includes('"') || value.includes("'"),
  hasSpace: /\s/.test(value),
  prefix: value.slice(0, 11),
}));

const client = new Anthropic();
try {
  await client.messages.create({
    model: 'claude-opus-5-5',
    max_tokens: 16,
    messages: [{ role: 'user', content: 'hi' }],
  });
  console.log(JSON.stringify({ ok: true }));
} catch (error) {
  console.log(JSON.stringify({
    name: error?.constructor?.name,
    status: error?.status,
    type: error?.error?.error?.type || error?.error?.type,
    message: error?.error?.error?.message || error?.message,
  }));
}
