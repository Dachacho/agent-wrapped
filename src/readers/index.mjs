// All harness readers, in display order. Each: { id, label, detect(env), read(env, opts) } (docs/CONTRACT.md §1).
import * as claudeCode from './claude-code.mjs';
import * as codex from './codex.mjs';
import * as cursor from './cursor.mjs';
import * as geminiCli from './gemini-cli.mjs';
import * as qwenCode from './qwen-code.mjs';
import * as opencode from './opencode.mjs';
import * as pi from './pi.mjs';
import * as mistralVibe from './mistral-vibe.mjs';
import * as openclaw from './openclaw.mjs';
import * as antigravity from './antigravity.mjs';

export const readers = [claudeCode, codex, cursor, geminiCli, qwenCode, opencode, pi, openclaw, mistralVibe, antigravity];
export { claudeCode, codex, cursor, geminiCli, qwenCode, opencode, pi, openclaw, mistralVibe, antigravity };
