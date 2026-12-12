#!/usr/bin/env node
// agent-wrapped: detect harnesses → read logs locally → build wrapped.json → render one HTML file → open it.
// Nothing about your usage leaves this machine.
import { currentHarness } from './whoami.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { readers } from './readers/index.mjs';
import { buildWrapped } from './stats/index.mjs';
import { render } from './render.mjs';
import { roastNumbersOk } from './stats/roast.mjs';

const run = promisify(execFile);
const HELP = `agent-wrapped — your year with AI coding agents, wrapped

usage: npx wrapped-agents [options]

  --year <yyyy>        year to wrap (default: this year)
  --handle <name>      GitHub username shown on the cards (default: detected)
  --skin <name>        wrapped | anthropic | claude-code | codex | cursor | gemini-cli | opencode | pi | openclaw | hermes | mistral-vibe | yours
                       (default: the harness you run it from, with its own theme; else your most-used one)
  --out <dir>          where to write the page (default: ${path.join(os.tmpdir(), 'agent-wrapped')})
  --json               build wrapped.json only and print its path (for agents)
  --from <file>        render from an existing wrapped.json instead of reading logs
  --roast "<line>"     your agent's roast (≤ 12 words, numbers from this wrap)
  --quip "<line>"     your agent's funny line for the tokens slide (numbers from compare.options)
  --day "<line>"       your agent's guess at what happened on your busiest day
  --join               put this wrap on the public leaderboard (gh if signed in, else opens the pre-filled page)
  --play "title | build | explore | run | research | delegate | life"  your agent's names for the playstyle radar
  --skill-lines "a | b | …"  one short line per top skill, in order (written by your agent; else "N runs")
  --offline            don't download the public leaderboard (the private "where you'd land" card shows only you)
  --habit <id>         which habit leads the manners slide (one of habits[].id in the json)
  --roast-by <name>    who wrote it, e.g. "Claude Code" (shown under the roast)
  --no-roast           no roast slide
  --show-projects      show project names (hidden by default)
  --no-git             skip git commits / PRs
  --no-open            don't open the browser
  -h, --help`;

function args(argv) {
  const a = { year: new Date().getFullYear(), out: path.join(os.tmpdir(), 'agent-wrapped'), git: true, open: true };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = () => argv[++i];
    if (k === '-h' || k === '--help') a.help = true;
    else if (k === '--year') a.year = +v();
    else if (k === '--handle') a.handle = v();
    else if (k === '--skin') a.skin = v();
    else if (k === '--out') a.out = path.resolve(v());
    else if (k === '--json') a.json = true;
    else if (k === '--from') a.from = path.resolve(v());
    else if (k === '--roast') a.roast = v();
    else if (k === '--no-roast') a.roast = '';
    else if (k === '--roast-by') a.roastBy = v();
    else if (k === '--habit') a.habit = v();
    else if (k === '--offline') a.offline = true;
    else if (k === '--skill-lines') a.skillLines = v();
    else if (k === '--play') a.play = v();
    else if (k === '--join') a.join = true;
    else if (k === '--quip') a.quip = v();
    else if (k === '--day') a.day = v();
    else if (k === '--show-projects') a.showProjects = true;
    else if (k === '--no-git') a.git = false;
    else if (k === '--no-open') a.open = false;
    else { console.error(`unknown option ${k}\n\n${HELP}`); process.exit(2); }
  }
  return a;
}

const log = (...m) => process.stderr.write(m.join(' ') + '\n');

/** GitHub username: gh (if already logged in) → git config github.user → null (the skill then asks) */
async function detectHandle() {
  try { const { stdout } = await run('gh', ['api', 'user', '--jq', '.login'], { timeout: 15000 }); if (stdout.trim()) return stdout.trim(); } catch {}
  try { const { stdout } = await run('git', ['config', '--global', 'github.user'], { timeout: 3000 }); if (stdout.trim()) return stdout.trim(); } catch {}
  return null;
}

function openFile(file) {
  const cmd = process.platform === 'darwin' ? ['open', [file]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', file]] : ['xdg-open', [file]];
  try { spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore' }).unref(); return true; } catch { return false; }
}

function cleanRoast(s, max = 14) {
  const r = String(s || '').replace(/\s+/g, ' ').trim();
  if (!r) return null;
  const words = r.split(' ');
  return words.length > max ? words.slice(0, max).join(' ') + '…' : r;
}

async function main() {
  const a = args(process.argv.slice(2));
  if (a.help) return console.log(HELP);
  const env = { home: os.homedir(), platform: process.platform, now: new Date(), year: a.year };
  let wrapped;
  // ask GitHub who you are right away, in parallel with reading (asking afterwards, under load, could time out → no name)
  const handleP = a.from || a.handle ? Promise.resolve(a.handle || null) : detectHandle();

  if (a.from) {
    wrapped = JSON.parse(fs.readFileSync(a.from, 'utf8'));
  } else {
    const t0 = Date.now(), facts = [];
    for (const r of readers) {
      let d;
      try { d = await r.detect(env); } catch (e) { log(`  ${r.label}: skipped (${e.message})`); continue; }
      if (!d?.found) continue;
      log(`  reading ${r.label}…`);
      try { facts.push(await r.read(env, { year: a.year, onProgress: m => log(`    ${m}`) })); }
      catch (e) { log(`  ${r.label}: could not read (${e.message})`); }
    }
    if (!facts.length) { log('No agent history found for', a.year, '(looked for Claude Code, Codex, Cursor, Gemini CLI, Qwen Code, OpenCode, Pi, OpenClaw, Antigravity and Mistral Vibe). If your agent keeps its logs somewhere else, open an issue: https://github.com/LeonardoDaviti/agent-wrapped/issues'); process.exit(1); }
    let extras = null;
    if (a.git) { try { const { collectExtras } = await import('./stats/git.mjs'); extras = await collectExtras({ home: env.home, year: a.year }); } catch (e) { log(`  git: skipped (${e.message})`); } }
    const handle = a.handle || await handleP;
    wrapped = buildWrapped(facts, { year: a.year, extras, handle, now: env.now, current: currentHarness() });
    log(`  done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }

  delete wrapped.letter; // retired: no agent letter slide
  if (a.handle) wrapped.handle = { ...(wrapped.handle || {}), github: a.handle, display: a.handle };
  if (a.skin) wrapped.theme = { ...(wrapped.theme || {}), skin: a.skin };
  if (a.roast !== undefined) {
    wrapped.roast = cleanRoast(a.roast);
    wrapped.roastBy = a.roastBy || 'your agent';
    // every number in the roast must exist in this wrap (agents sometimes reuse numbers from an older run)
    if (wrapped.roast && !roastNumbersOk(wrapped, wrapped.roast)) log(`warning: the roast cites numbers that aren't in this wrap; please re-write it from wrapped-${wrapped.year}.json`);
  }
  if (a.quip !== undefined && wrapped.compare) {
    const q = cleanRoast(a.quip, 18);
    if (q && !roastNumbersOk(wrapped, q)) log(`warning: the quip cites numbers that aren't in this wrap (use compare.options); please re-write it`);
    if (q) { wrapped.compare.text = q; wrapped.compare.by = a.roastBy || 'your agent'; }
  }
  for (const [key, val, max] of [['dayLine', a.day, 20]]) {
    if (val === undefined) continue;
    const t = String(val).replace(/\s+/g, ' ').trim(), words = t.split(' ');
    wrapped[key] = t ? (words.length > max ? words.slice(0, max).join(' ') + '…' : t) : null;
    if (wrapped[key] && !roastNumbersOk(wrapped, wrapped[key])) log(`warning: --${key === 'dayLine' ? 'day' : key} cites numbers that aren't in this wrap; please re-write it`);
  }
  if (a.skillLines !== undefined) {
    wrapped.skillLines = String(a.skillLines).split('|').map(x => cleanRoast(x, 9)).slice(0, 5);
    if (wrapped.skillLines.some(x => x && !roastNumbersOk(wrapped, x))) log('warning: --skill-lines cite numbers that aren\'t in this wrap; please re-write them');
  }
  if (a.play !== undefined && wrapped.playstyle) {
    const [title, ...labels] = String(a.play).split('|').map(x => cleanRoast(x, 4));
    wrapped.playstyle = { ...wrapped.playstyle, title: title || wrapped.playstyle.title,
      axes: wrapped.playstyle.axes.map(x => { const i = PLAY_ORDER.indexOf(x.id); return labels[i] ? { ...x, label: labels[i] } : x; }) };
  }
  if (a.habit !== undefined) {
    if ((wrapped.habits || []).some(h => h.id === a.habit)) wrapped.habit = a.habit;
    else log(`warning: --habit ${a.habit} is not one of: ${(wrapped.habits || []).map(h => h.id).join(', ')}`);
  }
  if (a.showProjects) wrapped.privacy = { ...(wrapped.privacy || {}), projectsHidden: false };

  fs.mkdirSync(a.out, { recursive: true });
  const json = path.join(a.out, `wrapped-${wrapped.year}.json`);
  fs.writeFileSync(json, JSON.stringify(wrapped, null, 1));
  if (a.json) { console.log(json); return; }

  // the public leaderboard, downloaded once (nothing about you is sent) → the private "where you'd land" card
  if (!a.json && !a.offline && !process.env.AW_OFFLINE) wrapped.board = await fetchBoard(wrapped);
  if (a.join) {
    const { join } = await import('./join.mjs');
    const r = await join(wrapped, { open: a.open ? openFile : null });
    if (r.via === 'gh') console.log(`Joined: ${r.url}\nThe leaderboard bot adds you within a minute: https://leonardodaviti.github.io/agent-wrapped/leaderboard.html`);
    else console.log(`Opened the pre-filled join page${a.open ? '' : ' (open it yourself)'}: press "Create" and the bot adds you within a minute.\n${r.url}`);
    return;
  }
  const page = render(wrapped, { outDir: a.out });
  console.log(page);
  // pasted into an agent ("wrap my 2026 with npx wrapped-agents") and no lines yet: the agent writes them, then opens the wrap
  const running = !a.from && a.roast === undefined && a.quip === undefined && currentHarness();
  if (running) { console.log(agentNote(json, NAMES[running] || running)); return; }
  if (a.open && !openFile(page)) log('Open this file in your browser:', page);
}

async function fetchBoard(w) {
  try {
    const r = await fetch('https://leonardodaviti.github.io/agent-wrapped/leaderboard.json', { signal: AbortSignal.timeout(3000) });
    if (!r.ok) return null;
    const b = await r.json(), me = String(w.handle?.github || '').toLowerCase();
    const players = (b.players || []).filter(p => p && p.github && p.tokens > 0).map(p => ({ github: p.github, tokens: p.tokens, harness: p.harness || null }));
    const others = players.filter(p => p.github.toLowerCase() !== me), you = w.totals?.tokens || 0;
    return { year: b.year, joined: players.length !== others.length, rank: others.filter(p => p.tokens > you).length + 1, total: others.length + 1, players: others.slice(0, 200) };
  } catch { return null; }
}
const PLAY_ORDER = ['build', 'explore', 'run', 'research', 'delegate', 'life']; // the order of names in --play
const NAMES = { 'claude-code': 'Claude Code', codex: 'Codex', cursor: 'Cursor', 'gemini-cli': 'Gemini CLI', 'qwen-code': 'Qwen Code', opencode: 'OpenCode', pi: 'Pi', openclaw: 'OpenClaw', antigravity: 'Antigravity', 'mistral-vibe': 'Mistral Vibe' };
// the brief the user's own agent gets: it writes the funny lines from the user's real numbers (we ship no jokes)
const agentNote = (json, who) => `
NOTE FOR THE AGENT RUNNING THIS: the wrap is built but has no lines yet. You write them, then open it.
Read ${json}. Write three lines from its numbers only, every number copied exactly:
  1. ROAST (≤ 14 words): be savage and creative, a comedian roasting a friend. Pick their most damning habit
     (please ×, Esc ×, undos, "you're right" ×, ALL CAPS, 3 a.m. prompts, rate limits, one-word prompts, word of the year)
     and twist it: a fake diagnosis, a fake job title, a court verdict, a breakup text, a sports stat. Roast the habit, never the person.
     No "polite but unsure" filler, no project names, no hedging.
  2. TOKENS (≤ 16 words): take a work + "times" from compare.options and make it ironic, not a recap: deadpan,
     absurd logic, a twist the reader doesn't see coming (e.g. "Read Moby-Dick 1,800 times. Still never found the bug.").
     Never just list two stats side by side. One number from the file at most besides the times.
  3. BUSIEST DAY (≤ 20 words): an ironic, oddly specific guess at what happened on busiest.date (deadpan beats cute).
  4. HABIT: the id from habits[] that says the most about them (please, caps, swears, undo, oneWord…), to face off against their Esc count.
  6. PLAYSTYLE: playstyle.axes says what their agents spent tool calls on (build = editing code, explore = reading code,
     run = terminal, research = web, delegate = running other agents, life = mail/calendar/chat/schedules). Give it a title
     (≤ 3 words, a character they'd recognise themselves in, e.g. "Terminal Goblin") and a 1–3 word name for each of the six
     sides, in that order, in their voice (e.g. run → "Bash addict", life → "Touching grass: 0%").
  5. SKILL LINES: one line per skill in top5.skills, in order, ≤ 8 words each, same ironic voice, about what that skill
     says about them (e.g. tdd → "41 runs. Tests first, panic second."). Use each skill's own count if you cite one.
Then run (it opens the browser):
  npx -y wrapped-agents --from "${json}" --roast "<1>" --quip "<2>" --day "<3>" --habit <4> --skill-lines "<5a> | <5b> | <5c> | <5d> | <5e>" --play "<6 title> | <build> | <explore> | <run> | <research> | <delegate> | <life>" --roast-by "${who}"
Then tell the user, in one line, to tap through; the last slide saves images and has a QR for their phone.
LEADERBOARD: if the user asked for it (e.g. "…and add me on the leaderboard"), run  npx -y wrapped-agents --from "${json}" --join  right after, without asking again;
otherwise offer it in one line. --join files the entry with gh, or opens a pre-filled page they confirm with one click.`;

main().catch(e => { log('agent-wrapped failed:', e.stack || e.message); process.exit(1); });
