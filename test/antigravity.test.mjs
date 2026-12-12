// Antigravity reader tests: synthetic fake home under test/fixtures/antigravity (Antigravity's brain transcripts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { antigravity } from '../src/readers/index.mjs';
import { baseModel, userText } from '../src/readers/antigravity.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = path.join(here, 'fixtures', 'antigravity');
const env = { home: fx, platform: process.platform, now: new Date('2026-12-04T12:00:00Z'), year: 2026 };
const read = () => antigravity.read(env, { year: 2026 });
const tokens = f => Object.values(f.models).reduce((a, m) => a + m.input + m.output + m.cacheRead + m.cacheWrite, 0);

test('antigravity: detect finds both app-data roots', async () => {
  const d = await antigravity.detect(env);
  assert.equal(d.found, true);
  const posix = p => p.split(path.sep).join('/');
  assert.deepEqual(d.roots.map(p => posix(path.relative(fx, p))).sort(), ['.gemini/antigravity', '.gemini/antigravity-cli']);
});

test('antigravity: transcript_full is preferred, conversations are not double counted, tokens and prompts', async () => {
  const f = await read();
  assert.equal(f.harness, 'antigravity');
  assert.equal(f.prompts.count, 3);                       // 2 from conv-a (full file), 1 from conv-b; 2025 prompt skipped
  assert.equal(f.sessions.count, 2);                      // conv-a is copied under antigravity/ but counted once
  assert.deepEqual(f.hours.reduce((a, b) => a + b, 0), 3);
  assert.deepEqual(Object.keys(f.days), ['2026-03-10', '2026-03-11']);
  assert.deepEqual(f.days['2026-03-10'].prompts, 2);
  assert.equal(tokens(f), 1050 + 1010 + 220 + 10);        // string counts from agy 1.4.8: input includes cache reads
  assert.deepEqual(Object.keys(f.models).sort(), ['claude-sonnet-5-5', 'gemini-4-hydrogen', 'gemini-4-neon']);
  assert.equal(f.models['gemini-4-neon'].input + f.models['gemini-4-neon'].cacheRead + f.models['gemini-4-neon'].output, 1060);
  assert.deepEqual(f.tools, { run_command: 1, edit_file: 1, invoke_subagent: 1 });
  assert.equal(f.subagents, 1);
  assert.equal(f.interrupts, 1);
  assert.deepEqual(f.rateLimits, { hits: 2, days: 1 });
  assert.deepEqual(f.gitUndos, { reset: 1, checkout: 0, stash: 0, restore: 0, revert: 0 });
  assert.equal(f.assistant.youreRight, 1); assert.equal(f.assistant.perfect, 1);
  assert.equal(f.coverage.from, '2026-03-10'); assert.equal(f.coverage.to, '2026-03-11');
  assert.ok(!JSON.stringify(f).includes('hunter2'), 'prompt text leaked');
});

test('antigravity: helpers', () => {
  assert.equal(baseModel('gemini-4-hydrogen-tiered-high'), 'gemini-4-hydrogen');
  assert.equal(baseModel('claude-sonnet-5-5-medium'), 'claude-sonnet-5-5');
  assert.equal(baseModel('gemini-4-neon'), 'gemini-4-neon');
  assert.equal(userText('<USER_REQUEST>\n<t3_code_instructions>\nlong\n</t3_code_instructions>\nfix it\n</USER_REQUEST><ADDITIONAL_METADATA>x</ADDITIONAL_METADATA>'), 'fix it');
  assert.equal(userText('<USER_REQUEST>\n<t3_code_instructions>\ntruncated'), null);
});
