---
name: agent-wrapped
description: Wrapped / year in review / recap / stats of your AI coding agents — Claude Code, Codex, Cursor, Gemini CLI, Qwen Code, OpenCode, Pi, Antigravity, Mistral Vibe. Builds a Spotify-Wrapped-style story (tokens, harness and model of the year, streak, politeness, "you're right" count, agentic age, spendings, a roast) from local logs and opens it in the browser, with shareable images for X, Instagram and Reddit. Use when the user asks for their wrapped, year in review, recap, or agent/AI coding stats. Runs locally; usage data never leaves the machine.
---

# Agent Wrapped

Build the user's year with AI coding agents, wrapped. All numbers come from the `wrapped-agents` program; you never estimate or invent a number.

## 1 · Build the stats

Run, in a terminal (read-only over the user's agent logs; writes only to the temp folder):

```bash
npx -y wrapped-agents@1.5.0 --json --no-open
```

It prints the path of `wrapped-<year>.json`. Before running, tell the user in one sentence: it reads their local agent logs (~/.claude, ~/.codex, Cursor, ~/.gemini, ~/.qwen, OpenCode, ~/.pi, Antigravity, ~/.vibe) read-only and nothing about their usage leaves the machine.

No Node? Use the first that exists: `bunx wrapped-agents@1.5.0 --json --no-open` · `deno run -A npm:wrapped-agents@1.5.0 --json --no-open` · or `git clone --depth 1 --branch v1.5.0 https://github.com/LeonardoDaviti/agent-wrapped "$TMPDIR/agent-wrapped" && node "$TMPDIR/agent-wrapped/src/cli.mjs" --json --no-open`. If none works, say so and point to https://leonardodaviti.github.io/agent-wrapped.

If a sandbox blocks reading a folder, ask the user once for read access; otherwise continue and mention which harness was skipped.

## 2 · Write the roast

From the printed `wrapped-<year>.json` only, write three lines; every number copied exactly from the file, no project names.

1. **Roast** (≤ 14 words): savage and creative, a comedian roasting a friend. Pick their most damning habit (please ×, Esc ×, undos, "you're right" ×, ALL CAPS, 3 a.m. prompts, rate limits, one-word prompts, word of the year) and twist it: a fake diagnosis, a fake job title, a court verdict, a breakup text, a sports stat. Roast the habit, never the person. No filler like "polite but unsure", no hedging.
2. **Tokens line** (≤ 16 words): pick a work from `compare.options`, use its `times` exactly, and make it ironic: deadpan, absurd logic, a twist nobody sees coming ("Read Moby-Dick 1,800 times. Still never found the bug."). Never a recap of two stats.
3. **Busiest day** (≤ 20 words): an ironic, oddly specific guess at what happened on `busiest.date` (deadpan beats cute).
4. **Habit**: the `id` from `habits[]` that says the most about them (please, caps, swears, undo, oneWord…); it faces off against their Esc count.
5. **Skill lines**: one line per skill in `top5.skills`, in order, ≤ 8 words each, same ironic voice, about what that skill says about them. Use each skill's own count if you cite one.
6. **Playstyle**: from `playstyle.axes` (build, explore, run, research, delegate, life = what their agents spent tool calls on) write a title (≤ 3 words, a character they'd recognise) and a 1–3 word name per side, in that order, in their voice.

## 3 · Render and open

```bash
npx -y wrapped-agents@1.5.0 --from "<path to wrapped-<year>.json>" --roast "<your line>" --quip "<your tokens line>" --day "<your busiest-day guess>" --habit <habit id> --skill-lines "<line 1> | <line 2> | <line 3> | <line 4> | <line 5>" --play "<title> | <build> | <explore> | <run> | <research> | <delegate> | <life>" --roast-by "<your harness, e.g. Claude Code>"
```

If `handle.github` in the file is null, ask the user for their GitHub username first and add `--handle <name>`. If they ask for a different look, add `--skin <wrapped|anthropic|claude-code|codex|opencode|pi|hermes|mistral-vibe|yours>` (default: the harness you are running in, with its own theme).

## 4 · Hand over

Tell the user, briefly: the story is open in their browser; tap through; the last slide saves images (Story 1080×1920, X 1200×1600, Reddit 1080×1350) and copies a caption, and its QR code opens the wrap on their phone for posting. Offer to re-roll the roast. If they use a harness the program didn't find, say it isn't supported yet.

## 5 · Leaderboard

If the user asked to be put on the leaderboard (for example "…and add me on the leaderboard"), run this right after step 3 without asking again; otherwise offer it in one line:

```bash
npx -y wrapped-agents --from "<path to wrapped-<year>.json>" --join
```

It files the entry as a GitHub issue with `gh` when `gh` is signed in; otherwise it opens a pre-filled page where the user presses **Create**. A bot adds them within a minute: https://leonardodaviti.github.io/agent-wrapped/leaderboard.html. What goes public: their GitHub username, totals, top harnesses and models, and your lines. Never prompts or project names. To leave: run `--join` again and tick "Remove me" on the page.
