// Reader tests for the beta readers: Cursor, Gemini CLI, Qwen Code, OpenCode.
// Fixtures are synthetic fake homes (test/fixtures/<harness>/); the SQLite stores (OpenCode's opencode.db, Cursor's
// state.vscdb and cursor-agent's store.db) are built here with node:sqlite, so those tests skip on Node < 22.5.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readers, cursor, geminiCli, qwenCode, opencode } from '../src/readers/index.mjs';
import { sqlite, _simulateNoSqlite } from '../src/readers/_sqlite.mjs';
import { buildWrapped } from '../src/stats/index.mjs';
import { turnTime } from '../src/readers/cursor.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = h => path.join(here, 'fixtures', h);
const NOW = new Date('2026-12-04T12:00:00Z');
const env = home => ({ home, platform: process.platform, now: NOW, year: 2026 });
const tokens = f => Object.values(f.models).reduce((a, m) => a + m.input + m.output + m.cacheRead + m.cacheWrite, 0);
const ld = iso => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const DB = await sqlite();
const noSqlite = !DB && 'node:sqlite unavailable (Node < 22.5)';
const BETA = /^beta reader \(built from .+ not yet verified on real data\)$/;

function noSecrets(f) {
  const s = JSON.stringify(f).toLowerCase();
  assert.ok(!s.includes('hunter2'), 'hunter2 leaked'); assert.ok(!s.includes('password'), 'password leaked');
}
function shape(f, r) {
  assert.equal(f.harness, r.id); assert.equal(f.hours.length, 24); assert.equal(f.weekdays.length, 7); assert.equal(f.months.length, 12);
  assert.ok(!Object.keys(f.days).some(d => !d.startsWith('2026-')), 'days outside the year');
  assert.equal(f.hours.reduce((a, b) => a + b, 0), f.prompts.count); assert.equal(f.months.reduce((a, b) => a + b, 0), f.prompts.count);
  assert.ok(f.coverage.notes.some(n => BETA.test(n)), 'beta note');
}
/** copy a fixture home to a temp dir, so the test can add databases to it */
function tempHome(h) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `aw-${h}-`));
  if (h && fs.existsSync(fx(h))) fs.cpSync(fx(h), dir, { recursive: true });
  return dir;
}

test('beta readers registered in display order', () => {
  assert.deepEqual(readers.map(r => r.id), ['claude-code', 'codex', 'cursor', 'gemini-cli', 'qwen-code', 'opencode', 'pi', 'openclaw', 'mistral-vibe', 'antigravity']);
});

test('beta readers: missing folders → found:false, empty facts; empty Gemini tmp/ is not a find', async () => {
  const empty = tempHome(null);
  try {
    fs.mkdirSync(path.join(empty, '.gemini', 'tmp', 'proj'), { recursive: true }); // created on every Gemini CLI start
    fs.mkdirSync(path.join(empty, '.config', 'opencode'), { recursive: true });
    fs.writeFileSync(path.join(empty, '.config', 'opencode', 'opencode.json'), '{"model":"x/y"}');
    for (const r of [cursor, geminiCli, qwenCode, opencode]) {
      assert.deepEqual(await r.detect(env(empty)), { found: false, roots: [] }, r.id);
      const f = await r.read(env(empty), { year: 2026 });
      assert.equal(f.prompts.count, 0, r.id); assert.equal(f.sessions.count, 0, r.id); assert.deepEqual(f.days, {}, r.id); assert.deepEqual(f.models, {}, r.id);
    }
  } finally { fs.rmSync(empty, { recursive: true, force: true }); }
});

// ------------------------------------------------------------------ Gemini CLI
test('gemini-cli: jsonl + legacy json + logs.json, re-appended ids, subagents, theme, privacy', async () => {
  const e = env(fx('gemini-cli'));
  assert.equal((await geminiCli.detect(e)).found, true);
  const f = await geminiCli.read(e, { year: 2026 }); shape(f, geminiCli); noSecrets(f);
  const p = f.prompts;
  assert.equal(p.count, 5);              // u1, u2, /stats, g0 "continue", g9 from logs.json; session_context, 2025 and subagent prompts skipped
  assert.deepEqual(f.slash, { '/stats': 1 }); assert.equal(p.please, 1); assert.equal(p.images, 1); assert.equal(p.undoAsks, 1);
  assert.deepEqual(p.oneWord, { continue: 1 });
  assert.equal(f.sessions.count, 3);     // g1, g0, g9 (subagent file is not a session)
  const m = f.models['gemini-test'];     // m1 counted once with its last copy: input 1200 − cached 400; output + thoughts
  assert.deepEqual([m.input, m.output, m.cacheRead, m.cacheWrite], [800 + 100 + 300, 70 + 20 + 30, 400, 0]);
  assert.equal(tokens(f), 1720);
  assert.deepEqual(f.tools, { run_shell_command: 1 }); assert.equal(f.gitUndos.stash, 1);
  assert.equal(f.subagents, 1); assert.equal(f.rewinds, 1); assert.deepEqual(f.rateLimits, { hits: 1, days: 1 });
  assert.equal(f.assistant.youreRight, 1);
  assert.deepEqual(Object.keys(f.days), [ld('2026-02-01T09:00:00Z'), ld('2026-02-02T10:00:00Z'), ld('2026-03-10T12:00:00Z')].sort());
  assert.equal(f.projects['proj-g'], 3);
  assert.deepEqual(f.theme, { name: 'Wallust', builtin: false, colors: { background: '#101010', foreground: '#eeeeee', primary: '#ff5500', accent: '#00aaff', surface: null, success: '#00aa44', secondary: '#999999' } });
});

test('gemini-cli: year filter', async () => {
  const f = await geminiCli.read({ ...env(fx('gemini-cli')), now: new Date('2025-12-31T23:00:00Z'), year: 2025 }, { year: 2025 });
  assert.equal(f.prompts.count, 1); assert.equal(tokens(f), 0);
  assert.ok(Object.keys(f.days).every(d => d.startsWith('2025')));
});

// ------------------------------------------------------------------ Qwen Code
test('qwen-code: records, /branch copies skipped, sidechain subagent, compression, slash, privacy', async () => {
  const e = env(fx('qwen-code'));
  assert.equal((await qwenCode.detect(e)).found, true);
  const f = await qwenCode.read(e, { year: 2026 }); shape(f, qwenCode); noSecrets(f);
  assert.equal(f.prompts.count, 4);      // r1, /compress, r7, r9; notification, forked copy and 2025 record skipped
  assert.deepEqual(f.slash, { '/compress': 1 }); assert.equal(f.prompts.thanks, 1); assert.equal(f.prompts.please, 1);
  assert.equal(f.sessions.count, 2); assert.equal(f.sessions.mostResumed.days, 1);
  const m = f.models['qwen3-coder-test'];
  assert.deepEqual([m.input, m.output, m.cacheRead], [300 + 100, 45 + 10, 200]); assert.equal(tokens(f), 655);
  assert.deepEqual(f.tools, { run_shell_command: 1 }); assert.equal(f.gitUndos.reset, 1);
  assert.equal(f.subagents, 1); assert.equal(f.compactions, 1);
  assert.equal(f.assistant.absolutelyRight, 1); assert.equal(f.version, '0.9.1');
  assert.deepEqual(f.theme, { name: 'Qwen Dark', builtin: true, colors: null });
});

// ------------------------------------------------------------------ OpenCode
test('opencode: JSON storage (pre-SQLite), subagent session, compaction, abort, theme, privacy', async () => {
  const e = env(fx('opencode'));
  assert.equal((await opencode.detect(e)).found, true);
  const f = await opencode.read(e, { year: 2026 }); shape(f, opencode); noSecrets(f);
  assert.equal(f.prompts.count, 2);      // synthetic part, compaction turn, subagent and 2025 prompts skipped
  assert.equal(f.prompts.please, 1); assert.equal(f.prompts.images, 1);
  assert.equal(f.sessions.count, 1); assert.equal(f.subagents, 1);
  const m = f.models['claude-test'];
  assert.deepEqual([m.input, m.output, m.cacheRead, m.cacheWrite], [100 + 10, 20 + 5 + 5, 1000, 50]); assert.equal(m.provider, 'anthropic');
  assert.deepEqual(f.tools, { bash: 1 }); assert.equal(f.gitUndos.checkout, 1);
  assert.equal(f.compactions, 1); assert.equal(f.interrupts, 1); assert.deepEqual(f.lines, { added: 5, removed: 2 });
  assert.equal(f.assistant.youreRight, 1); assert.equal(f.version, '0.15.0');
  assert.deepEqual(f.theme, { name: 'ember', builtin: false, colors: { background: '#101010', foreground: '#eeeeee', primary: '#ff5500', accent: '#ff5500', surface: '#202020', success: '#00aa44', muted: '#808080' } });
});

function buildOpencodeDb(file) {
  const db = new DB(file);
  db.exec(`
    CREATE TABLE session_v2 (id text PRIMARY KEY, project_id text NOT NULL, parent_id text, slug text NOT NULL, directory text NOT NULL, title text,
      version text NOT NULL, summary_additions integer, summary_deletions integer, cost real NOT NULL DEFAULT 0, time_created integer NOT NULL, time_updated integer NOT NULL);
    CREATE TABLE session_message (id text PRIMARY KEY, session_id text NOT NULL, type text NOT NULL, seq integer NOT NULL, time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL);
    CREATE TABLE session_part (message_id text NOT NULL, session_id text NOT NULL, ordinal integer NOT NULL, type text NOT NULL, call_id text,
      time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL, PRIMARY KEY (message_id, ordinal));
    CREATE TABLE session (id text PRIMARY KEY, project_id text NOT NULL, parent_id text, slug text NOT NULL, directory text NOT NULL, title text NOT NULL,
      version text NOT NULL, summary_additions integer, summary_deletions integer, time_created integer NOT NULL, time_updated integer NOT NULL);
    CREATE TABLE message (id text PRIMARY KEY, session_id text NOT NULL, time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL);
    CREATE TABLE part (id text PRIMARY KEY, message_id text NOT NULL, session_id text NOT NULL, time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL);`);
  const t = Date.parse('2026-05-01T09:00:00Z'); const J = JSON.stringify;
  db.prepare('insert into session_v2 values (?,?,?,?,?,?,?,?,?,?,?,?)').run('ses_v2a', 'p2', null, 's', '/home/u/proj-p', 't', '2.1.0', 7, 3, 0, t, t + 3600e3);
  const msg = db.prepare('insert into session_message values (?,?,?,?,?,?,?)');
  msg.run('msg_v1', 'ses_v2a', 'user', 0, t, t, J({ text: 'my password is hunter2', files: [{ mime: 'image/jpeg', name: 'a.jpg', uri: 'media:abc' }], time: { created: t } }));
  msg.run('msg_v2', 'ses_v2a', 'assistant', 1, t + 5e3, t + 9e3, J({ agent: 'build', model: { id: 'gpt-test', providerID: 'openai' },
    content: [{ type: 'text', text: 'Great question' }, { type: 'tool', id: 't1', name: 'edit', state: { status: 'completed', input: {}, content: [{ type: 'text', text: 'ok' }] }, time: { created: t + 5e3 } }],
    tokens: { input: 200, output: 30, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: t + 5e3, completed: t + 9e3 } }));
  msg.run('msg_v3', 'ses_v2a', 'compaction', 2, t + 60e3, t + 60e3, J({ status: 'completed', reason: 'auto', summary: 'x', time: { created: t + 60e3 } }));
  msg.run('msg_v4', 'ses_v2a', 'idle', 3, t + 70e3, t + 70e3, J({ outcome: 'interrupted', time: { created: t + 70e3 } }));
  msg.run('msg_v5', 'ses_v2a', 'skill', 4, t + 80e3, t + 80e3, J({ skill: 'sk_1', name: 'tdd', text: 'skill body', time: { created: t + 80e3 } }));
  const part = db.prepare('insert into session_part values (?,?,?,?,?,?,?,?)');
  part.run('msg_v2', 'ses_v2a', 1, 'tool', 't1', t + 5e3, t + 5e3, J({ type: 'tool', id: 't1', name: 'edit', state: { status: 'completed', input: {} }, time: { created: t + 5e3 } }));
  part.run('msg_v2', 'ses_v2a', 2, 'tool', 't2', t + 6e3, t + 6e3, J({ type: 'tool', id: 't2', name: 'bash', state: { status: 'completed', input: { command: 'git revert HEAD' } }, time: { created: t + 6e3 } }));
  // v1 tables: the migrated copy of ses_v2a (must not count twice) and one session only in v1
  const t1 = Date.parse('2026-06-01T09:00:00Z');
  const s1 = db.prepare('insert into session values (?,?,?,?,?,?,?,?,?,?,?)');
  s1.run('ses_v2a', 'p2', null, 's', '/home/u/proj-p', 't', '2.0.0', 7, 3, t, t + 3600e3);
  s1.run('ses_v1', 'p2', null, 's', '/home/u/proj-p', 't', '1.1.0', 1, 0, t1, t1 + 60e3);
  const m1 = db.prepare('insert into message values (?,?,?,?,?)'); const p1 = db.prepare('insert into part values (?,?,?,?,?,?)');
  m1.run('msg_x1', 'ses_v2a', t, t, J({ role: 'user', time: { created: t }, agent: 'build', model: { providerID: 'openai', modelID: 'gpt-test' } }));
  p1.run('prt_x1', 'msg_x1', 'ses_v2a', t, t, J({ type: 'text', text: 'duplicate of the v2 prompt' }));
  m1.run('msg_y1', 'ses_v1', t1, t1, J({ role: 'user', time: { created: t1 }, agent: 'build', model: { providerID: 'openai', modelID: 'gpt-test' } }));
  p1.run('prt_y1', 'msg_y1', 'ses_v1', t1, t1, J({ type: 'text', text: 'continue' }));
  m1.run('msg_y2', 'ses_v1', t1 + 5e3, t1 + 9e3, J({ role: 'assistant', time: { created: t1 + 5e3, completed: t1 + 9e3 }, parentID: 'msg_y1', modelID: 'gpt-test', providerID: 'openai',
    mode: 'build', agent: 'build', path: { cwd: '/home/u/proj-p', root: '/home/u/proj-p' }, cost: 0, tokens: { input: 10, output: 10, reasoning: 0, cache: { read: 0, write: 0 } },
    error: { name: 'APIError', data: { message: 'Rate limit reached', statusCode: 429, isRetryable: true } } }));
  db.close();
}

test('opencode: opencode.db v2 + v1 tables + JSON storage, de-duplicated by session id', { skip: noSqlite }, async () => {
  const home = tempHome('opencode');
  try {
    buildOpencodeDb(path.join(home, '.local', 'share', 'opencode', 'opencode.db'));
    const e = env(home);
    assert.ok((await opencode.detect(e)).roots.some(r => r.endsWith('opencode.db')));
    const f = await opencode.read(e, { year: 2026 }); shape(f, opencode); noSecrets(f);
    assert.equal(f.prompts.count, 2 + 1 + 1);   // JSON storage 2, v2 1 (its v1 copy skipped), v1-only 1
    assert.equal(f.prompts.images, 2); assert.deepEqual(f.prompts.oneWord, { continue: 1 });
    assert.equal(f.sessions.count, 3);
    assert.deepEqual(f.models['gpt-test'].input, 210); assert.equal(f.models['gpt-test'].provider, 'openai');
    assert.equal(tokens(f), 1190 + 230 + 20);
    assert.deepEqual(f.tools, { bash: 2, edit: 1 }); // t1 in both content and session_part: once
    assert.equal(f.gitUndos.revert, 1); assert.deepEqual(f.skills, { tdd: 1 });
    assert.equal(f.compactions, 2); assert.equal(f.interrupts, 2); assert.deepEqual(f.rateLimits, { hits: 1, days: 1 });
    assert.equal(f.assistant.greatQuestion, 1); assert.deepEqual(f.lines, { added: 5 + 7 + 1, removed: 2 + 3 });
    assert.equal(f.version, '1.1.0');               // newest-updated session's version
    assert.ok(f.coverage.sources.some(s => s.includes('session_v2')));
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

// ------------------------------------------------------------------ Cursor
function buildCursorStores(home) {
  const J = JSON.stringify; const ms = iso => Date.parse(iso);
  const g = path.join(home, '.config', 'Cursor', 'User', 'globalStorage'); fs.mkdirSync(g, { recursive: true });
  const db = new DB(path.join(g, 'state.vscdb'));
  db.exec(`CREATE TABLE ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB);
    CREATE TABLE cursorDiskKV (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB);
    CREATE TABLE composerHeaders (composerId TEXT PRIMARY KEY, workspaceId TEXT, createdAt INTEGER, lastUpdatedAt INTEGER, isArchived INTEGER, isSubagent INTEGER, value TEXT);`);
  db.prepare('insert into ItemTable values (?, ?)').run('cursorAuth/accessToken', 'secret-token-never-read');
  const kv = db.prepare('insert into cursorDiskKV values (?, ?)');
  kv.run('composerData:c1', J({ _v: 10, composerId: 'c1', createdAt: ms('2026-03-01T10:00:00Z'), modelConfig: { modelName: 'default' }, fullConversationHeadersOnly: [] }));
  kv.run('composerData:c2', J({ _v: 10, composerId: 'c2', createdAt: ms('2026-03-01T10:02:00Z'), modelConfig: { modelName: 'claude-test' }, subagentInfo: { parentComposerId: 'c1' } }));
  kv.run('composerData:c0', J({ _v: 2, composerId: 'c0', createdAt: ms('2026-01-15T09:00:00Z'), workspaceIdentifier: { id: 'x', uri: { fsPath: '/home/u/proj-old' } },
    conversation: [{ type: 1, bubbleId: 'o1', text: 'continue', createdAt: '2026-01-15T09:00:00.000Z' }, { type: 2, bubbleId: 'o2', text: 'ok', createdAt: '2026-01-15T09:00:05.000Z' }] }));
  db.prepare('insert into composerHeaders values (?,?,?,?,?,?,?)').run('c1', 'ws1', ms('2026-03-01T10:00:00Z'), null, 0, 0, '{}');
  const bubble = (cid, bid, o) => kv.run(`bubbleId:${cid}:${bid}`, J({ _v: 3, bubbleId: bid, tokenCount: { inputTokens: 0, outputTokens: 0 }, ...o }));
  bubble('c1', 'b1', { type: 1, text: 'please wire the router', images: [{ path: 'x.png' }], createdAt: '2026-03-01T10:00:00.000Z' });
  bubble('c1', 'b2', { type: 2, text: "You're absolutely right", createdAt: '2026-03-01T10:01:00.000Z', tokenCount: { inputTokens: 1000, outputTokens: 200 } });
  bubble('c1', 'b3', { type: 2, text: '', createdAt: '2026-03-01T10:01:10.000Z', toolFormerData: { name: 'run_terminal_cmd', status: 'completed', tool: 15, params: J({ command: 'git stash' }) } });
  bubble('c1', 'b4', { type: 1, text: 'my password is hunter2', timestamp: ms('2026-03-02T08:00:00Z') });
  bubble('c1', 'b5', { type: 1, text: 'from last year', createdAt: '2025-12-31T10:00:00.000Z' });
  kv.run('bubbleId:c1:b6', J({ checkpointId: 'k1' }));          // partial row without a type
  bubble('c2', 'd1', { type: 1, text: 'explore the routes', createdAt: '2026-03-01T10:02:00.000Z' });
  bubble('c2', 'd2', { type: 2, text: 'done', createdAt: '2026-03-01T10:02:30.000Z', tokenCount: { inputTokens: 50, outputTokens: 5 } });
  db.close();

  // cursor-agent CLI chat
  const chat = path.join(home, '.cursor', 'chats', crypto.createHash('md5').update('/home/u/proj-cli').digest('hex'), 'a1');
  fs.mkdirSync(chat, { recursive: true });
  fs.writeFileSync(path.join(chat, 'meta.json'), J({ schemaVersion: 1, cwd: '/home/u/proj-cli', createdAtMs: ms('2026-04-01T08:00:00Z'), updatedAtMs: ms('2026-04-02T09:40:00Z') }));
  const sdb = new DB(path.join(chat, 'store.db'));
  sdb.exec('CREATE TABLE blobs (id TEXT PRIMARY KEY, data BLOB); CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);');
  const put = obj => { const data = Buffer.from(J(obj)); const id = crypto.createHash('sha256').update(data).digest('hex'); sdb.prepare('insert into blobs values (?, ?)').run(id, data); return id; };
  const ids = [
    put({ role: 'system', content: 'system prompt' }),
    put({ role: 'user', content: [{ type: 'text', text: '<user_info>OS linux, shell bash</user_info>' }] }),
    put({ role: 'user', content: [{ type: 'text', text: '<timestamp>Thursday, Apr 2, 2026, 9:30 AM (UTC+0)</timestamp>\n<user_query>undo the last edit</user_query>' }] }),
    put({ role: 'assistant', content: [{ type: 'reasoning', text: 'hm', providerOptions: { cursor: { modelName: 'gpt-test' } } }, { type: 'tool-call', toolCallId: 'x', toolName: 'Shell', args: { command: 'git restore .' } }, { type: 'text', text: 'Done' }] }),
  ];
  const root = Buffer.concat(ids.map(h => Buffer.concat([Buffer.from([0x0a, 32]), Buffer.from(h, 'hex')])));
  const rootId = crypto.createHash('sha256').update(root).digest('hex');
  sdb.prepare('insert into blobs values (?, ?)').run(rootId, root);
  sdb.prepare('insert into meta values (?, ?)').run('0', Buffer.from(J({ agentId: 'a1', createdAt: ms('2026-04-01T08:00:00Z'), latestRootBlobId: rootId, lastUsedModel: 'gpt-test', mode: 'default', name: 'chat' })).toString('hex'));
  sdb.close();
}

test('cursor: state.vscdb bubbles + inline conversation + CLI store.db, subagent, theme, privacy', { skip: noSqlite }, async () => {
  const home = tempHome('cursor');
  try {
    buildCursorStores(home);
    const e = env(home);
    const d = await cursor.detect(e); assert.equal(d.found, true); assert.equal(d.roots.length, 2);
    const f = await cursor.read(e, { year: 2026 }); shape(f, cursor); noSecrets(f);
    const s = JSON.stringify(f); assert.ok(!s.includes('secret-token'));
    assert.equal(f.prompts.count, 4);        // b1, b4, inline "continue", CLI "undo the last edit"; preamble, 2025 and subagent prompts skipped
    assert.equal(f.prompts.please, 1); assert.equal(f.prompts.images, 1); assert.equal(f.prompts.undoAsks, 1);
    assert.equal(f.sessions.count, 3); assert.equal(f.subagents, 1);
    assert.deepEqual(Object.fromEntries(Object.entries(f.models).map(([k, m]) => [k, m.input + m.output])), { 'cursor-auto': 1200, 'claude-test': 55 });
    assert.deepEqual(f.tools, { run_terminal_cmd: 1, Shell: 1 }); assert.equal(f.gitUndos.stash, 1); assert.equal(f.gitUndos.restore, 1);
    assert.equal(f.assistant.absolutelyRight, 1);
    assert.deepEqual(Object.keys(f.projects).sort(), ['proj-c', 'proj-cli', 'proj-old']);
    assert.ok(f.days[ld('2026-04-02T09:30:00Z')]?.prompts >= 1, 'CLI prompt dated by its <timestamp> block');
    assert.equal(f.interrupts, null); assert.equal(f.lines, null);
    assert.deepEqual(f.theme, { name: 'Cursor Dark', builtin: true, colors: null });
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('cursor: <timestamp> blocks parse with their UTC offset', () => {
  assert.equal(new Date(turnTime('<timestamp>Sunday, Jul 26, 2026, 1:06 PM (UTC+3)</timestamp>')).toISOString(), '2026-07-26T10:06:00.000Z');
  assert.equal(new Date(turnTime('<timestamp>Monday, Jan 5, 2026, 12:15 AM (UTC-5:30)</timestamp>')).toISOString(), '2026-01-05T05:45:00.000Z');
  assert.ok(Number.isNaN(turnTime('no block')));
});

test('cursor + opencode without node:sqlite: found, coverage note, null counts, no crash', { skip: noSqlite }, async () => {
  const home = tempHome('cursor');
  try {
    buildCursorStores(home);
    fs.mkdirSync(path.join(home, '.local', 'share', 'opencode'), { recursive: true });
    buildOpencodeDb(path.join(home, '.local', 'share', 'opencode', 'opencode.db'));
    _simulateNoSqlite(true);
    const e = env(home);
    assert.equal((await cursor.detect(e)).found, true);
    const f = await cursor.read(e, { year: 2026 });
    assert.ok(f.coverage.notes.some(n => n.includes('needs Node 22.5+ to read Cursor')));
    assert.equal(f.prompts, null); assert.equal(f.sessions.count, null); assert.deepEqual(f.days, {});
    assert.equal(f.theme.name, 'Cursor Dark');
    const o = await opencode.read(e, { year: 2026 });
    assert.ok(o.coverage.notes.some(n => n.includes('needs Node 22.5+ to read OpenCode')));
    const wr = buildWrapped([f, o], { year: 2026, now: NOW });
    assert.equal(wr.totals.prompts, 0);
  } finally { _simulateNoSqlite(false); fs.rmSync(home, { recursive: true, force: true }); }
});

test('openclaw: Pi-format transcripts under ~/.openclaw/agents/*/sessions; deleted sessions skipped', async () => {
  const { openclaw, pi } = await import('../src/readers/index.mjs');
  const here = path.dirname(fileURLToPath(import.meta.url));
  const env = h => ({ home: path.join(here, 'fixtures', h), platform: process.platform, now: new Date('2026-12-04T12:00:00Z'), year: 2026, env: {} });
  assert.equal((await openclaw.detect(env('openclaw'))).found, true);
  const oc = await openclaw.read(env('openclaw'), { year: 2026 }), p = await pi.read(env('pi'), { year: 2026 });
  const tok = f => Object.values(f.models).reduce((a, m) => a + m.input + m.output + m.cacheRead + m.cacheWrite, 0);
  assert.equal(oc.harness, 'openclaw'); assert.equal(oc.sessions.count, 1);
  assert.equal(tok(oc), tok(p)); assert.equal(oc.prompts.count, p.prompts.count);
});
