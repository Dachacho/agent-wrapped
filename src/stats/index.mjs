import os from 'node:os';
import path from 'node:path';
import { tokenComparison } from './compare.mjs';
import { mergeTools } from './awards.mjs';
// Stats engine: HarnessFacts[] (+ optional Extras) → Wrapped (CONTRACT §4). Pure: no I/O, no network.
import { spendings, normalizeModel, modelLabel, PRICES } from './spendings.mjs';
import { tierFor } from './tiers.mjs';
import { agenticAge } from './age.mjs';
import { agentTwin } from './twin.mjs';
import { buildAwards } from './awards.mjs';

export const SKINS = ['wrapped', 'anthropic', 'claude-code', 'codex', 'cursor', 'gemini-cli', 'opencode', 'pi', 'openclaw', 'hermes', 'mistral-vibe'];
/** harnesses that wear another harness's skin (Qwen Code forked Gemini CLI; Antigravity runs Gemini) */
const SKIN_OF = { 'qwen-code': 'gemini-cli', antigravity: 'gemini-cli' };

const isNum = v => typeof v === 'number' && Number.isFinite(v);
/** sum that stays null when every input is unknown */
const nsum = vals => { let s = null; for (const v of vals) if (isNum(v)) s = (s || 0) + v; return s; };
const nmax = vals => { let s = null; for (const v of vals) if (isNum(v) && (s == null || v > s)) s = v; return s; };
const addVec = (len, vecs) => { const ok = vecs.filter(v => Array.isArray(v) && v.length === len); if (!ok.length) return null; const out = Array(len).fill(0); for (const v of ok) v.forEach((x, i) => { out[i] += x || 0; }); return out; };
const addMaps = maps => { const ok = maps.filter(m => m && typeof m === 'object'); if (!ok.length) return null; const out = {}; for (const m of ok) for (const [k, v] of Object.entries(m)) if (isNum(v)) out[k] = (out[k] || 0) + v; return out; };
const r2 = x => Math.round(x * 100) / 100;
const tokSum = t => (t.input || 0) + (t.output || 0) + (t.cacheRead || 0) + (t.cacheWrite || 0);

/** skills arrive as "plugin:skill" or "skill"; count both under the bare skill name */
const bareSkills = m => { if (!m) return m; const out = {}; for (const [k, v] of Object.entries(m)) { const b = k.split(':').pop(); out[b] = (out[b] || 0) + v; } return out; };

/** longest run of consecutive YYYY-MM-DD dates → { days, from, to } */
export function longestStreak(dates) {
  const ds = [...new Set(dates)].sort();
  let best = null, start = null, prev = null, len = 0;
  for (const d of ds) {
    const t = Date.parse(d + 'T00:00:00Z');
    if (prev != null && t - prev === 864e5) len++; else { len = 1; start = d; }
    if (!best || len > best.days) best = { days: len, from: start, to: d };
    prev = t;
  }
  return best || { days: 0, from: null, to: null };
}

/** merge HarnessFacts[] into one aggregate (still facts-shaped, plus per-harness bookkeeping) */
export function mergeFacts(facts, year) {
  const pre = `${year}-`;
  const days = {};   // date → { prompts, active }
  for (const f of facts) for (const [d, v] of Object.entries(f.days || {})) {
    if (!d.startsWith(pre)) continue;
    const o = days[d] || (days[d] = { prompts: 0, active: false });
    o.prompts += v.prompts || 0;
    if ((v.prompts || 0) > 0 || (v.sessions || 0) > 0 || (v.tokens || 0) > 0) o.active = true;
  }
  const models = {}, byMonth = {};
  for (const f of facts) for (const [id, t] of Object.entries(f.models || {})) {
    const key = normalizeModel(id);
    const o = models[key] || (models[key] = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, estimated: false });
    for (const k of ['input', 'output', 'cacheRead', 'cacheWrite']) o[k] += t[k] || 0;
    o.estimated = o.estimated || !!t.estimated;
    if (t.local != null) o.local = o.local || t.local;
    if (t.provider) o.provider = t.provider;
    const bm = byMonth[key] || (byMonth[key] = {});
    for (const [mo, v] of Object.entries(t.byMonth || {})) if (mo.startsWith(pre)) bm[mo] = (bm[mo] || 0) + v;
  }
  const P = f => f.prompts || {};
  const sess = facts.map(f => f.sessions || {});
  const longest = sess.map(s => s.longest).filter(l => l && isNum(l.activeHours)).sort((a, b) => b.activeHours - a.activeHours)[0] || null;
  const mostResumed = sess.map(s => s.mostResumed).filter(l => l && isNum(l.days)).sort((a, b) => b.days - a.days)[0] || null;
  const rl = facts.map(f => f.rateLimits).filter(Boolean);
  const lines = facts.map(f => f.lines).filter(Boolean);
  const asst = facts.map(f => f.assistant).filter(Boolean);
  const swears = facts.map(f => P(f).swears).filter(Boolean);
  return {
    days, models, byMonth,
    prompts: nsum(facts.map(f => P(f).count)) || 0,
    sessions: nsum(sess.map(s => s.count)),
    longest, mostResumed,
    maxConcurrent: nmax(sess.map(s => s.maxConcurrent)),
    hours: addVec(24, facts.map(f => f.hours)),
    weekdays: addVec(7, facts.map(f => f.weekdays)),
    months: addVec(12, facts.map(f => f.months)),
    short: nsum(facts.map(f => P(f).short)),
    please: nsum(facts.map(f => P(f).please)),
    thanks: nsum(facts.map(f => P(f).thanks)),
    caps: nsum(facts.map(f => P(f).caps)),
    images: nsum(facts.map(f => P(f).images)),
    undoAsks: nsum(facts.map(f => P(f).undoAsks)),
    swears: swears.length ? { total: nsum(swears.map(s => s.total)), byWord: addMaps(swears.map(s => s.byWord)) } : null,
    oneWord: addMaps(facts.map(f => P(f).oneWord)),
    words: addMaps(facts.map(f => P(f).words)),
    phrases: addMaps(facts.map(f => P(f).phrases)),
    medianWords: mergedMedian(facts),
    tools: addMaps(facts.map(f => f.tools)),
    skills: bareSkills(addMaps(facts.map(f => f.skills))),
    mcp: addMaps(facts.map(f => f.mcp)),
    projects: addMaps(facts.map(f => f.projects)),
    slash: addMaps(facts.map(f => f.slash)),
    subagents: nsum(facts.map(f => f.subagents)),
    interrupts: nsum(facts.map(f => f.interrupts)),
    compactions: nsum(facts.map(f => f.compactions)),
    rateLimits: rl.length ? { hits: nsum(rl.map(r => r.hits)) || 0, days: nmax(rl.map(r => r.days)) } : null,
    lines: lines.length ? { added: nsum(lines.map(l => l.added)), removed: nsum(lines.map(l => l.removed)) } : null,
    gitUndos: addMaps(facts.map(f => f.gitUndos)),
    rewinds: nsum(facts.map(f => f.rewinds)),
    assistant: asst.length ? { youreRight: nsum(asst.map(a => a.youreRight)), absolutelyRight: nsum(asst.map(a => a.absolutelyRight)), perfect: nsum(asst.map(a => a.perfect)), greatQuestion: nsum(asst.map(a => a.greatQuestion)) } : null,
  };
}

/**
 * Median prompt length across harnesses. Exact when every harness ships prompts.wordHist
 * ({ words: count }, proposed optional field); else the prompt-weighted mean of medians, rounded to a whole word.
 */
export function mergedMedian(facts) {
  const ps = facts.map(f => f.prompts || {}).filter(p => (p.count || 0) > 0);
  if (!ps.length) return null;
  if (ps.every(p => p.wordHist && typeof p.wordHist === 'object')) {
    const h = addMaps(ps.map(p => p.wordHist)), keys = Object.keys(h).map(Number).sort((a, b) => a - b);
    const n = keys.reduce((a, k) => a + h[k], 0); let c = 0;
    for (const k of keys) { c += h[k]; if (c >= n / 2) return k; }
  }
  const known = ps.filter(p => isNum(p.medianWords));
  if (!known.length) return null;
  const n = known.reduce((a, p) => a + p.count, 0);
  return Math.round(known.reduce((a, p) => a + p.medianWords * p.count, 0) / n);
}

/** default theme rule (CONTRACT §6) + "yours" token mapping (§5) */
export function pickTheme(topFacts) {
  if (!topFacts) return { skin: 'wrapped', yours: null };
  const h = SKIN_OF[topFacts.harness] || topFacts.harness;
  const skin = SKINS.includes(h) ? h : 'wrapped';
  const th = topFacts.theme;
  if (!th || th.builtin !== false || !th.colors) return { skin, yours: null };
  const c = th.colors, y = {};
  const set = (k, v) => { if (v) y[k] = v; };
  set('bg', c.background); set('fg', c.foreground); set('ink', c.background);
  set('sf', c.surface); set('lg', c.surface); set('li', c.primary); set('pp', c.primary);
  set('pk', c.accent); set('lv', c.cream || c.secondary); set('or', c.muted || c.subtle); set('bl', c.surfaceAlt); set('gr', c.success);
  return { skin: 'yours', yours: y };
}

/** calendar days of `year` covered up to `now` (inclusive), for perDay */
function daysSoFar(year, now) {
  const start = Date.UTC(year, 0, 1), endOfYear = Date.UTC(year, 11, 31);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const end = Math.min(endOfYear, Math.max(start, today));
  return Math.round((end - start) / 864e5) + 1;
}

/**
 * facts: HarnessFacts[] · opts: { year, extras?, handle? (string | { github, display, avatar }), now? (Date), roast? }
 * → Wrapped (CONTRACT §4)
 */
// tool name → kind of work. Life = the personal-assistant side (mail, calendar, chat apps, schedules, docs): OpenClaw-style use.
const PLAY = [
  ['life', 'Life admin', /gmail|mail|calendar|slack|telegram|whatsapp|discord|imessage|signal|notion|todoist|reminder|spotify|cron|schedule|wakeup|home.?assistant|docs__|drive|contacts|shopping|travel/i],
  ['delegate', 'Bossing agents', /^(agent|task|spawn_agent|send_?message|sendmessage|wait_agent|followup_task|list_?agents|subagenthandback|interrupt_agent|workflow|taskstop|taskcreate|taskupdate|taskoutput|wait|self\.wait|subagents?)$/i],
  ['research', 'Web digging', /websearch|webfetch|web_search|open_url|news_search|browser|fetch_url|search_web|connector_web/i],
  ['build', 'Shipping code', /^(write|edit|multiedit|notebookedit|apply_patch|create_file|str_replace|file_system\.(write_file|edit)|patch)$/i],
  ['explore', 'Reading code', /^(read|grep|glob|ls|list|find|search|file_system\.read_file|skill\.read|codebase_search|view)$/i],
  ['run', 'Terminal', /^(bash|exec|shell|run_shell_command|local_shell|js|python|file_system\.bash|monitor|process\..*|terminal|exec_command)$/i],
];
const ARCH = { build: 'The Shipper', explore: 'The Detective', run: 'The Terminal Goblin', research: 'The Rabbit-Holer', delegate: 'The Agent Boss', life: 'The Life Hacker' };
export function playstyleOf(tools) {
  const c = Object.fromEntries(PLAY.map(([k]) => [k, 0]));
  for (const [name, n] of Object.entries(tools || {})) { const hit = PLAY.find(([, , re]) => re.test(name)); if (hit) c[hit[0]] += n; }
  const total = Object.values(c).reduce((a, b) => a + b, 0); if (!total) return null;
  const axes = PLAY.map(([id, label]) => ({ id, label, count: c[id], share: Math.round(1000 * c[id] / total) / 1000 }));
  const top = [...axes].sort((a, b) => b.count - a.count)[0];
  return { axes, top: top.id, title: ARCH[top.id] };
}

export function buildWrapped(facts, { year, extras = null, handle = null, now = new Date(), roast = null, current = null } = {}) {
  facts = (facts || []).filter(Boolean);
  year = year || now.getFullYear();
  const m = mergeFacts(facts, year);

  // totals
  const activeDates = Object.entries(m.days).filter(([, v]) => v.active).map(([d]) => d);
  const streak = longestStreak(activeDates);
  const modelIds = Object.keys(m.models);
  const tokens = facts.some(f => f.models) ? modelIds.reduce((a, id) => a + tokSum(m.models[id]), 0) : null;
  const cacheRead = modelIds.reduce((a, id) => a + (m.models[id].cacheRead || 0), 0);
  const io = modelIds.reduce((a, id) => a + (m.models[id].input || 0) + (m.models[id].output || 0), 0);
  // readers report toolCalls incl. counts from before tool names exist (e.g. Claude Code stats-cache); fall back to summing names
  const toolCalls = facts.some(f => f.toolCalls) ? facts.reduce((a, f) => a + (f.toolCalls || (f.tools ? Object.values(f.tools).reduce((x, y) => x + y, 0) : 0)), 0) : (m.tools ? Object.values(m.tools).reduce((a, b) => a + b, 0) : null);
  const totals = {
    prompts: m.prompts, sessions: m.sessions, activeDays: activeDates.length,
    streak: { days: streak.days, from: streak.from, to: streak.to },
    tokens, ioTokens: io || null, cacheShare: tokens ? r2(cacheRead / tokens) : null,
    toolCalls, subagents: m.subagents,
  };

  // harnesses by prompts
  const harnesses = facts.map(f => ({ id: f.harness, label: f.label, prompts: (f.prompts && f.prompts.count) || 0 }))
    .sort((a, b) => b.prompts - a.prompts)
    .map(h => ({ ...h, share: m.prompts ? r2(h.prompts / m.prompts) : 0 }));

  // spendings + models by tokens
  const sp = spendings(m.models, { days: daysSoFar(year, now) });
  const models = modelIds.map(id => ({ id, label: modelLabel(id), tokens: tokSum(m.models[id]), ...(m.models[id].local ? { local: true } : {}) }))
    .filter(x => x.tokens > 0).sort((a, b) => b.tokens - a.tokens)
    .map(x => ({ ...x, share: tokens ? Math.round(1000 * x.tokens / tokens) / 1000 : 0, usd: sp.perModel[x.id] == null ? null : Math.round(sp.perModel[x.id]) }));

  // series + model race
  const series = {
    months: m.months || Array(12).fill(0), hours: m.hours || Array(24).fill(0), weekdays: m.weekdays || Array(7).fill(0),
    days: Object.fromEntries(Object.entries(m.days).filter(([, v]) => v.prompts > 0).sort().map(([d, v]) => [d, v.prompts])),
    race: modelRace(m.byMonth, year),
  };
  const raceWinners = raceWinnersOf(series.race);

  // story extras: busiest day, top 5 lists, "guess your #1 model" quiz
  const dayList = Object.entries(series.days).sort((a, b) => b[1] - a[1]);
  const busiest = dayList.length ? { date: dayList[0][0], prompts: dayList[0][1],
    peakHour: (m.hours || []).indexOf(Math.max(...(m.hours || [0]))) } : null;
  const topN = (o, n = 5) => Object.entries(o || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, n);
  // top projects: local-only slide (never exported, never in share links); the home folder and user/host names are not projects
  const NOT_PROJECTS = new Set([os.userInfo().username, os.hostname(), path.basename(os.homedir()), '~', 'tmp', 'Desktop', 'Documents', 'Projects', 'home'].filter(Boolean).map(x => x.toLowerCase()));
  const projects = topN(Object.fromEntries(Object.entries(m.projects || {}).filter(([k]) => !NOT_PROJECTS.has(k.toLowerCase()))));
  // habits for the manners slide: the user's agent picks the most roastable one (--habit); default please
  const ow = Object.entries(m.oneWord || {}).sort((x, y) => y[1] - x[1])[0];
  const habits = [
    ['please', 'Please', m.please, 'You were polite'], ['thanks', 'Thanks', m.thanks, 'You were grateful'],
    ['caps', 'ALL CAPS', m.caps, 'You yelled'], ['swears', 'Swears', m.swears?.total, 'You swore'],
    ['undo', 'Undo', m.undoAsks, 'You regretted'], ['screenshots', 'Screenshots', m.images, 'You showed, not told'],
    ['oneWord', ow ? '“' + ow[0] + '”' : null, ow ? ow[1] : null, 'Your favourite reply'],
  ].filter(([, w, n]) => w && n > 0).map(([id, word, count, line]) => ({ id, word, count, line }));
  const habit = habits.find(h => h.id === 'please')?.id || [...habits].sort((x, y) => y.count - x.count)[0]?.id || null;
  // cloud vs local: tokens served by models on this machine (llama.cpp, Ollama, LM Studio, …) vs hosted ones
  const localTok = models.filter(x => x.local).reduce((n, x) => n + x.tokens, 0);
  const localCloud = localTok > 0 ? { local: localTok, cloud: Math.max(0, tokens - localTok), share: Math.round(1000 * localTok / (tokens || 1)) / 1000,
    models: models.filter(x => x.local).slice(0, 4).map(x => [x.label, x.tokens]) } : null;
  // playstyle: what the agents spent their tool calls on (all harnesses, MCP included)
  const playstyle = playstyleOf({ ...(m.tools || {}), ...Object.fromEntries(Object.entries(m.mcp || {}).map(([k, v]) => ['mcp__' + k, v])) });
  const top5 = { tools: topN(mergeTools(m.tools)), skills: topN(m.skills), models: models.slice(0, 5).map(x => [x.label, x.share]) };
  const DECOYS = ['Opus 5.5', 'Sonnet 5.5', 'GPT-6 Astra', 'Gemini 3 Pro', 'Opus 5', 'Devstral 2', 'Qwen3 Coder', 'Haiku 5.5'];
  let quiz = null;
  if (models.length) {
    const answer = models[0].label;
    const pool = [...models.slice(1, 3).map(x => x.label), ...DECOYS].filter((x, i, a) => x !== answer && a.indexOf(x) === i);
    const choices = [answer, ...pool.slice(0, 2)];
    for (let i = choices.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [choices[i], choices[j]] = [choices[j], choices[i]]; }
    quiz = { question: 'Which model did you use most?', choices, answer, share: models[0].share };
  }

  // tier, age, twin
  const tier = tierFor(m.prompts, totals.activeDays, totals.tokens);
  const hTot = m.hours ? m.hours.reduce((a, b) => a + b, 0) : 0;
  const wTot = m.weekdays ? m.weekdays.reduce((a, b) => a + b, 0) : 0;
  const shares = {
    lateShare: hTot ? (m.hours[22] + m.hours[23] + m.hours.slice(0, 5).reduce((a, b) => a + b, 0)) / hTot : null,
    weekendShare: wTot ? (m.weekdays[5] + m.weekdays[6]) / wTot : null,
    shortShare: m.prompts && m.short != null ? m.short / m.prompts : null,
    pleaseShare: m.prompts && m.please != null ? m.please / m.prompts : null,
    medianWords: m.medianWords,
  };
  const ageR = m.prompts ? agenticAge({ ...shares, streakDays: streak.days }) : null;
  const coAuthored = extras && extras.commits ? Object.values(extras.commits.coAuthored || {}).reduce((a, b) => a + b, 0) : null;
  const twin = m.prompts ? agentTwin({
    ...shares, agentClass: tier.power, topTier: tier.top === 1,
    subagentsPerSession: m.subagents != null && m.sessions ? m.subagents / m.sessions : null,
    longestActiveHours: m.longest ? m.longest.activeHours : null,
    harnessShares: harnesses.map(h => h.share), coAuthoredCommits: coAuthored,
  }) : null;

  const top = facts.find(f => f.harness === (harnesses[0] && harnesses[0].id));
  const h = typeof handle === 'string' ? { github: handle, display: handle, avatar: null }
    : { github: handle?.github ?? null, display: handle?.display ?? handle?.github ?? null, avatar: handle?.avatar ?? null };

  const w = {
    schema: 1, year, generatedAt: now.toISOString(),
    compare: tokenComparison(totals.ioTokens),
    busiest, top5, quiz, dayLine: null, habits, habit, localCloud, playstyle, projects: projects.length ? projects : null,
    handle: h,
    coverage: facts.map(f => ({ harness: f.harness, label: f.label, from: f.coverage?.from ?? null, to: f.coverage?.to ?? null, notes: f.coverage?.notes || [] })),
    // the harness the user ran us from wears the wrap (with its custom theme); else the most-used one
    theme: pickTheme(facts.find(f => current && f.harness === current && (f.prompts?.count > 0 || f.sessions?.count > 0)) || top),
    totals, harnesses, models, series,
    spendings: { usd: sp.usd, perDay: sp.perDay, priceDate: sp.priceDate, unpriced: sp.unpriced, local: sp.local, byModel: sp.byModel },
    tier: { score: tier.score, top: tier.top, label: tier.label, power: tier.power },
    age: ageR ? { years: ageR.years, why: ageR.why } : null,
    twin,
    awards: [],
    roast,
    privacy: { projectsHidden: true },
  };
  w.awards = buildAwards({ w, m, extras, tierLine: tier.line, raceWinners });
  return w;
}

/** months from the first month with tokens to the last; top 5 models by tokens; values = tokens per month */
export function modelRace(byMonth, year) {
  const months = new Set();
  for (const bm of Object.values(byMonth)) for (const [mo, v] of Object.entries(bm)) if (v > 0) months.add(mo);
  if (!months.size) return { months: [], models: [] };
  const sorted = [...months].sort(), out = [];
  let [y, mo] = sorted[0].split('-').map(Number);
  const [ly, lm] = sorted.at(-1).split('-').map(Number);
  while (y < ly || (y === ly && mo <= lm)) { out.push(`${y}-${String(mo).padStart(2, '0')}`); if (++mo > 12) { mo = 1; y++; } }
  const totals = Object.entries(byMonth).map(([id, bm]) => [id, Object.values(bm).reduce((a, b) => a + b, 0)]).filter(([, t]) => t > 0).sort((a, b) => b[1] - a[1]);
  // keep every model that won a month, then fill to 5 by total tokens
  const winners = new Set(out.map(mo => { let best = null; for (const [id, bm] of Object.entries(byMonth)) if ((bm[mo] || 0) > 0 && (!best || bm[mo] > byMonth[best][mo])) best = id; return best; }).filter(Boolean));
  const ids = [...winners];
  for (const [id] of totals) { if (ids.length >= Math.max(5, winners.size)) break; if (!ids.includes(id)) ids.push(id); }
  const firstMonth = id => out.findIndex(mo => (byMonth[id][mo] || 0) > 0);
  ids.sort((a, b) => firstMonth(a) - firstMonth(b));
  return { months: out, models: ids.map(id => ({ label: modelLabel(id), values: out.map(mo => byMonth[id][mo] || 0) })) };
}

function raceWinnersOf(race) {
  const seq = [];
  race.months.forEach((_, i) => {
    let best = null;
    for (const r of race.models) if (r.values[i] > 0 && (!best || r.values[i] > best.values[i])) best = r;
    if (best && seq.at(-1) !== best.label) seq.push(best.label);
  });
  return seq;
}

export { PRICES };
