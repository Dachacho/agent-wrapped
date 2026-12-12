// Antigravity reader (Google Antigravity: the `agy` CLI, the desktop app and the IDE): one JSONL transcript per
// conversation. Official home is the app-data dir under ~/.gemini — antigravity-cli/ (agy), antigravity/ (desktop app),
// antigravity-ide/, antigravity-backup/, antigravity-acp/ — plus clients that run `agy acp` with their own app-data dir.
//   <app-data>/brain/<conversation-id>/.system_generated/logs/transcript[ _full].jsonl
// One object per step: { step_index, source, type, status, created_at, content, thinking, model?, tool_calls?,
// input_tokens?, cache_read_tokens?, output_tokens? }. Tokens are on PLANNER_RESPONSE steps: input_tokens is fresh input,
// cache_read_tokens is cache hits, output_tokens includes thinking. agy 1.4.8 wrote the counts as strings and included
// cache reads inside input_tokens, so that case subtracts them. Older builds omit the fields: missing is unknown, not 0.
// The same usage is also in conversations/<uuid>.db (protobuf in steps.metadata / gen_metadata); the transcript is
// simpler and is what Antigravity itself writes for its brain, so it is the only source read here.
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  eachLine, parse, isDir, walk, localDate, toMs, windowOf, maxConcurrent, gitUndoKinds,
  emptyUndos, phraseCounts, emptyAssistant, addPhrases, inc, addTok, emptyFacts, day, countPromptTime,
  finishCoverage, longestSession, mostResumed, realEnv,
} from './_util.mjs';
import { PromptStats } from './_prompts.mjs';
import { mapFiles } from './_pool.mjs';

export const id = 'antigravity';
export const label = 'Antigravity';

const BRAIN = `${path.sep}brain${path.sep}`;
const CONV = /[\\/]brain[\\/]([^\\/]+)[\\/]/;
const RATE = /\b429\b|rate.?limit|too many requests|quota|resource.?exhausted/i;
const SUBAGENT_TOOLS = /(?:^|_)(?:invoke_subagent|manage_subagents|spawn_agent|delegate_task)$/i;
// Antigravity encodes the thinking level in the model id (gemini-4-neon-high, claude-sonnet-5-5-medium…)
const EFFORT = /-(?:extra-low|low|medium|high|tiered|control|thinking|agent|orchestrator|trial)$/;
// context the client injects into the typed prompt; only the <user_request> body is the user's own words
const INJECTED = /<(t3_code_instructions|context_handoff|additional_metadata|runtime_info|user_information|environment_details|agents_md|user_rules)>[\s\S]*?<\/\1>/gi;
const INJECTED_OPEN = /<(?:t3_code_instructions|context_handoff|additional_metadata|runtime_info|user_information|environment_details|agents_md|user_rules)\b/i;
const USER_BLOCK = /<user_request>([\s\S]*?)<\/user_request>/i;

/** model id without its effort suffix; claude-sonnet-5-5-high → claude-sonnet-5-5 */
export function baseModel(m) {
  let s = String(m || '').trim();
  for (let i = 0; i < 3; i++) { const n = s.replace(EFFORT, ''); if (n === s) break; s = n; }
  return s;
}

/** a token count as agy writes it: number, numeric string, else unknown */
function count(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string' && /^\d+$/.test(v.trim())) return Number(v.trim());
  return undefined;
}

/** the user's own words from a transcript content block; null when only injected instructions survived */
export function userText(content) {
  let t = String(content || '');
  const m = USER_BLOCK.exec(t);
  if (m) t = m[1];
  else if (INJECTED_OPEN.test(t)) return null; // no envelope and injected context: the prompt text is not recoverable
  t = t.replace(INJECTED, ' ').replace(/<\/?user_request>/gi, ' ');
  if (INJECTED_OPEN.test(t)) return null;       // injected block truncated before its closing tag
  return t.replace(/\s+/g, ' ').trim() || null;
}

const convId = p => (CONV.exec(p) || [])[1] || path.basename(path.dirname(path.dirname(path.dirname(p))));
const isTranscript = (n, p) => (n === 'transcript.jsonl' || n === 'transcript_full.jsonl')
  && p.includes(BRAIN) && p.includes(`${path.sep}.system_generated${path.sep}`);

/** every folder that can hold Antigravity app data (existing or not), deduped */
async function dataRoots(env) {
  const gemini = path.join(env.home, '.gemini');
  const out = ['.acp-appdata', 'agy-appdata', 'antigravity', 'antigravity-cli', 'antigravity-ide', 'antigravity-backup', 'antigravity-acp']
    .map(n => path.join(gemini, n));
  let ents = [];
  try { ents = await fsp.readdir(gemini, { withFileTypes: true }); } catch {}
  for (const e of ents) if (e.isDirectory() && /^(?:agy-appdata\d*|antigravity-.+|\.acp-appdata)$/.test(e.name)) out.push(path.join(gemini, e.name));
  const custom = realEnv(env, 'ANTIGRAVITY_DATA_DIR');
  if (custom) for (const p of custom.split(',')) if (p.trim()) out.push(path.resolve(p.trim()));
  // ACP clients (T3 Code) keep their own Antigravity app data next to their session store
  out.push(path.join(env.home, '.t3', 'userdata', 'providers', 'antigravity'));
  return [...new Set(out)];
}

/** walk the roots → one transcript file per conversation: transcript_full.jsonl wins, else the largest copy */
async function transcripts(env) {
  const byConv = new Map();
  for (const root of await dataRoots(env)) {
    if (!(await isDir(root))) continue;
    for (const file of await walk(root, isTranscript)) {
      const conv = convId(file.path), full = file.path.endsWith('transcript_full.jsonl');
      const prev = byConv.get(conv);
      if (!prev) { byConv.set(conv, file); continue; }
      const prevFull = prev.path.endsWith('transcript_full.jsonl');
      if (full !== prevFull ? full : file.size > prev.size) byConv.set(conv, file);
    }
  }
  return [...byConv.values()];
}

export async function detect(env) {
  const roots = [];
  for (const root of await dataRoots(env)) {
    if ((await isDir(root)) && (await walk(root, isTranscript)).length) roots.push(root);
  }
  return { found: roots.length > 0, roots };
}

export async function scanFile(file, ctx) {
  const r = { conv: convId(file), t: [], prompts: [], tok: [], tools: [], undo: [], phr: [], rl: [], interrupts: 0 };
  const win = ms => ms >= ctx.start && ms < ctx.end;
  await eachLine(file, line => {
    const o = parse(line); if (!o || typeof o !== 'object') return;
    const ms = toMs(o.created_at); if (!win(ms)) return;
    const type = o.type;
    if (type === 'USER_INPUT') {
      if (o.source && o.source !== 'USER_EXPLICIT') return;
      const text = userText(o.content);
      if (text) r.prompts.push([ms, text]);
      return;
    }
    if (type !== 'PLANNER_RESPONSE') {
      if ((type === 'ERROR_MESSAGE' || o.status === 'ERROR' || o.status === 'CANCELED') && RATE.test(String(o.error || ''))) r.rl.push(ms);
      return;
    }
    r.t.push(ms);
    if (o.status === 'CANCELED') r.interrupts++;
    let i = count(o.input_tokens), cr = count(o.cache_read_tokens), out = count(o.output_tokens);
    if (i !== undefined || cr !== undefined || out !== undefined) {
      // agy 1.4.8 wrote strings and folded cache reads into input_tokens
      if (typeof o.input_tokens === 'string') i = Math.max(0, (i || 0) - (cr || 0));
      r.tok.push([baseModel(o.model) || 'antigravity', ms, i || 0, out || 0, cr || 0]);
    }
    for (const tc of Array.isArray(o.tool_calls) ? o.tool_calls : []) {
      const name = tc && typeof tc.name === 'string' ? tc.name : '?';
      r.tools.push(name);
      const cmd = tc && tc.args && (tc.args.CommandLine || tc.args.command_line || tc.args.command);
      const u = gitUndoKinds(String(cmd || '')); if (u) r.undo.push(u);
    }
    const pc = phraseCounts(`${o.thinking || ''}\n${o.content || ''}`); if (pc) r.phr.push(pc);
    if (RATE.test(String(o.error || ''))) r.rl.push(ms);
  });
  return r;
}

export async function read(env, opts = {}) {
  const w = windowOf(env, opts); const progress = opts.onProgress || (() => {});
  const f = emptyFacts(id, label); const ps = new PromptStats();
  const files = await transcripts(env);
  for (const root of new Set(files.map(file => file.path.slice(0, file.path.indexOf(`${path.sep}brain${path.sep}`))))) {
    f.coverage.sources.push(path.relative(env.home, root) + path.sep + '…/transcript[_full].jsonl');
  }
  const sessions = new Map(), bySession = new Map(), concEv = [];
  const undos = emptyUndos(), assistant = emptyAssistant();
  let interrupts = 0, subagents = 0, rlHits = 0; const rlDays = new Set();
  progress(`${label}: ${files.length} transcripts`);
  await mapFiles(import.meta.url, 'scanFile', files, { start: w.start, end: w.end }, (r, file) => {
    const conv = convId(file.path);
    if (r.t.length) { const s = sessions.get(conv) || { t: [] }; for (const t of r.t) s.t.push(t); sessions.set(conv, s); }
    for (const [ms, text] of r.prompts) {
      ps.add(text); countPromptTime(f, ms); concEv.push([ms, conv]);
      const s = bySession.get(conv) || { days: new Set() }; s.days.add(localDate(ms)); bySession.set(conv, s);
    }
    for (const [m, ms, i, o, cr] of r.tok) { addTok(f.models, m, ms, i, o, cr, 0); day(f, localDate(ms)).tokens += i + o + cr; }
    for (const n of r.tools) { inc(f.tools, n); if (SUBAGENT_TOOLS.test(n)) subagents++; }
    for (const u of r.undo) for (const k of u) undos[k]++;
    for (const c of r.phr) addPhrases(assistant, c);
    for (const ms of r.rl) { rlHits++; rlDays.add(localDate(ms)); }
    interrupts += r.interrupts;
  }, { onProgress: m => progress(label + ': ' + m) });

  for (const [, s] of sessions) {
    let mn = Infinity; for (const t of s.t) { if (t < mn) mn = t; day(f, localDate(t)); }
    day(f, localDate(mn)).sessions++; f.sessions.count++;
  }
  f.sessions.longest = longestSession(sessions);
  f.sessions.mostResumed = mostResumed(bySession);
  f.sessions.maxConcurrent = maxConcurrent(concEv);
  f.prompts = ps.toJSON(); f.slash = ps.slash;
  f.subagents = subagents; f.interrupts = interrupts;
  f.rateLimits = rlHits ? { hits: rlHits, days: rlDays.size } : null;
  f.gitUndos = undos; f.assistant = assistant;
  f.coverage.notes.push('beta reader (Antigravity brain transcripts; transcript_full.jsonl is preferred over the truncated sibling)');
  f.coverage.notes.push('tokens = input + cache read + output per planner step; older agy builds omit them (unknown, not 0)');
  f.coverage.notes.push('prompts whose text was truncated down to injected instructions are skipped; model is absent in older transcripts');
  return finishCoverage(f);
}
