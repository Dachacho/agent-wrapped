# Agent Wrapped · data contract (v1)

Three layers, each a pure function of the one before it. Nothing in any layer sends data anywhere.

```
readers (src/readers/<harness>.mjs)  →  HarnessFacts[]
stats   (src/stats/index.mjs)         →  Wrapped   (wrapped.json)
page    (page/story.html)             ←  window.WRAPPED = Wrapped
```

Runtime: Node ≥ 18 (also Bun/Deno), ES modules, **zero dependencies**. Readers must stream files line by line (users have 10+ GB of logs) and never hold whole files in memory. All times are local time unless a field says UTC.

## 1 · Reader interface

```js
// src/readers/<harness>.mjs
export const id = 'claude-code';            // 'claude-code' | 'codex' | 'cursor' | 'gemini-cli' | 'qwen-code' | 'opencode' | 'pi' | 'antigravity' | 'mistral-vibe'
export const label = 'Claude Code';
export async function detect(env) {}        // → { found: bool, roots: [absolute paths] }
export async function read(env, opts) {}    // → HarnessFacts
// env  = { home, platform, now: Date, year }   (tests pass a fixture home)
// opts = { year, onProgress?(msg) }
```

Readers count text **inside the reader** using `src/privacy.mjs` and never return prompt or response text. The only words that leave a reader are single words / 2–3 word phrases from `privacy.tokens()` (credentials, paths, emails, URLs, user/host names already dropped).

## 2 · HarnessFacts (one per harness)

Every count covers `year` only (Jan 1 – now, local time). Unknown = `null`, never 0-by-guess.

```jsonc
{
  "harness": "claude-code", "label": "Claude Code", "version": "2.1.325" | null,
  "coverage": { "from": "2026-04-04", "to": "2026-12-04", "sources": ["history.jsonl", "stats-cache.json", "projects/*.jsonl"], "notes": ["transcripts only since 2026-10-08 (30-day cleanup)"] },

  "days":     { "2026-04-04": { "prompts": 12, "sessions": 2, "tokens": 123456 } },   // local dates
  "hours":    [24 ints, prompts per local hour],
  "weekdays": [7 ints, prompts, Mon..Sun],
  "months":   [12 ints, prompts, Jan..Dec],

  "sessions": { "count": 1041, "longest": { "activeHours": 197.9, "wallHours": 1346, "project": "x", "start": "ISO" } | null,
                "mostResumed": { "days": 42, "project": "x" } | null, "maxConcurrent": 7 | null },

  "prompts": {
    "count": 7559, "medianWords": 17, "short": 1610,          // short = < 5 words
    "please": 1190, "thanks": 12, "caps": 2, "images": 372,
    "swears": { "total": 29, "byWord": { "wtf": 13 } },
    "undoAsks": 41,                                           // "revert", "undo", "put it back", "roll back", "you broke"
    "oneWord": { "continue": 20, "push": 17 },                // top 20 one-word prompts
    "words":   { "run": 875 },                                // top 200, counted once per prompt, prompts > 120 words skipped
    "phrases": { "status update": 395 }                       // top 100 2–3 word phrases
  },

  "models": { "claude-opus-5-5": { "input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0,
                                   "byMonth": { "2026-11": 26470000000 }, "estimated": false } },
  // tokens de-duplicated (Claude Code: by message.id). estimated=true when derived from an aggregate × factor.

  "tools":  { "Bash": 138159 },  "skills": { "emil-design-eng": 44 },  "mcp": { "server": 0 },
  "slash":  { "/resume": 488 },
  "subagents": 1926, "interrupts": 28, "compactions": 90,
  "rateLimits": { "hits": 28, "days": 7 },
  "lines": { "added": 700021, "removed": 22365 },
  "gitUndos": { "reset": 84, "checkout": 67, "stash": 43, "restore": 13, "revert": 11 },
  "rewinds": 29,
  "assistant": { "youreRight": 77, "absolutelyRight": 2, "perfect": 0, "greatQuestion": 0 },
  "theme": { "name": "dark", "builtin": true, "colors": null | { "background": "#..", "foreground": "#..", "primary": "#..", "accent": "#..", "surface": "#..", "success": "#.." } }
}
```

## 3 · Extras (src/stats/git.mjs, optional)
`{ commits: { total, coAuthored: { claude: n, codex: n, ... } }, prs: { total, byAgent: {...} } | null, reverts: { count, biggestLines } }` from `git log` in repos under the user's home the agent already knows (read-only; skipped if git is missing). Only commits authored by the user's own git email.

## 4 · Wrapped (wrapped.json → window.WRAPPED)

```jsonc
{
  "schema": 1, "year": 2026, "generatedAt": "ISO",
  "handle": { "github": "leonardodaviti" | null, "display": "leonardodaviti", "avatar": null },
  "coverage": [ { "harness": "claude-code", "label": "Claude Code", "from": "...", "to": "...", "notes": [] } ],
  "theme": { "skin": "claude-code", "yours": null | { /* page tokens, see §5 */ } },
  "totals": { "prompts": 9946, "sessions": 1282, "activeDays": 219, "streak": { "days": 35, "from": "...", "to": "..." },
              "tokens": 67186477338, "cacheShare": 0.97, "toolCalls": 415141, "subagents": 4732 },
  "harnesses": [ { "id": "claude-code", "label": "Claude Code", "prompts": 7559, "share": 0.76 } ],
  "models":    [ { "id": "claude-opus-5-5", "label": "Opus 5.5", "tokens": 46428728661, "share": 0.69, "usd": 17140 | null } ],
  "series": { "months": [12], "hours": [24], "weekdays": [7], "days": { "2026-04-04": 12 },
              "race": { "months": ["2026-04", ...], "models": [ { "label": "Opus 5.5", "values": [..] } ] } },
  "spendings": { "usd": 29429, "perDay": 81, "priceDate": "2026-11-03", "unpriced": ["gpt-6-astra"], "local": ["qwen3.6-35b"], "byModel": [ { "label": "Opus 5.5", "usd": 17140, "tokens": 46428728661 } ] },
  "tier": { "score": 2178174, "top": 1, "label": "Top 1%", "power": "Tokenmaxxer" },
  "age":  { "years": 35, "why": ["17-word prompts", "35-day streak", "20% after 22:00", "19% please"] },
  "twin": { "name": "The Marathoner", "match": 91, "why": "198 h in one session" },
  "awards": [ { "id": "harness", "label": "Harness of the Year", "value": "Claude Code", "detail": "76% of prompts", "source": "prompts per harness" } ],
  "roast": null | "one line, ≤ 12 words, cites a real number (written by the user's agent from this file)",
  "privacy": { "projectsHidden": true }
}
```

Award ids (v1): harness, model, tokens, spendings, prompts, sessions, streak, marathon, swarm, peakHour, politeness, backseat, lines, mostResumed, wordOfYear, agentClass, tier, skill, rateLimits, age, twin, youreRight, modelRace, caps, screenshots, compactions, prs, ctrlZ, roast.

## 5 · Page tokens (skins and "yours")
`bg fg ink sf pp opp lg obl li pk lv or bl gr fd fw fst ls lh fm tt r` — see `SK` in `page/story.html` for the 8 brand skins. "yours" maps a harness theme: background→bg, foreground→fg, background→ink, surface→sf/lg, primary→li/pp, accent→pk, cream/secondary→lv, muted/subtle→or, surfaceAlt→bl, success→gr.

## 6 · Default theme rule
The user's #1 harness by prompts; if that harness uses a custom theme with colors → "yours"; else its brand skin.

## 7 · Amendments (accepted 2026-12-04)
1. HarnessFacts `prompts.wordHist` (optional `{ "<words>": count }`): lets stats compute an exact combined median.
2. HarnessFacts `models[id].local` / `.provider` (optional): a reader may mark a model as served locally; otherwise `prices.json` name patterns decide.
3. `spendings.byModel` includes unpriced models with `usd: null` (receipt shows "unpriced").
4. `series.race.models[].values` are **raw token counts**; the page scales them (never assume billions).
5. `spendings.perDay` = total ÷ calendar days of the year so far.
6. `roastBy`: who wrote the roast (`--roast-by`, e.g. "Claude Code"); default "your agent". No roast unless an agent passes one.
