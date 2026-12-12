// The public leaderboard page (site/leaderboard.html), built from leaderboard/players.json at deploy time: static HTML, no fetch.
// Our look (the landing's faces and HUD), one scrolling list; every row wears its player's main harness theme. Trophies = tokens.
import fs from 'node:fs';
import path from 'node:path';
import { logos } from './render.mjs';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const big = n => n >= 1e12 ? (n / 1e12).toFixed(2) + 'T' : n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : Math.round(n).toLocaleString('en-US');
const NAMES = { 'claude-code': 'Claude Code', codex: 'Codex', cursor: 'Cursor', 'gemini-cli': 'Gemini CLI', 'qwen-code': 'Qwen Code', opencode: 'OpenCode', pi: 'Pi', openclaw: 'OpenClaw', antigravity: 'Antigravity', 'mistral-vibe': 'Mistral Vibe' };
// row themes = the landing's harness palettes (site/index.html), so a row reads as "that harness" at a glance
const THEME = `
.r{--bg:#141413;--fg:#f3f0e8;--dim:#8f8c84;--acc:#d77757;--sf:#232220;--line:#f3f0e81f;--fd:'Commit Mono',ui-monospace,monospace;--fwt:700;--fs:normal;--fl:-.04em;--tt:none}
.r.codex{--bg:radial-gradient(80% 140% at 10% 0%,#dbdffe,transparent),radial-gradient(70% 160% at 95% 80%,#a4cdfb,transparent),#eef0ff;--fg:#0b0b0b;--dim:#474b66;--acc:#3b5bfd;--sf:#ffffffb3;--line:#0b0b0b1f;--fd:'Mona Sans',system-ui,sans-serif;--fl:-.04em}
.r.pi{--bg:linear-gradient(#ffffff08 1px,transparent 1px) 0 0/22px 22px,linear-gradient(90deg,#ffffff08 1px,transparent 1px) 0 0/22px 22px,#0d1116;--fg:#ebe7e4;--dim:#9fa4ab;--acc:#6a9fcc;--sf:#18202b;--fd:'Source Serif 4',Georgia,serif;--fwt:600;--fs:italic;--fl:-.02em}
.r.mistral-vibe{--bg:linear-gradient(90deg,#ffaf01 0 20%,#ff8204 0 40%,#fa500f 0 60%,#e51300 0 80%,#c4001d 0) top/100% 5px no-repeat,#1d1d2a;--fg:#f5f4ef;--dim:#a9a8b8;--acc:#ff8204;--sf:#2c2c3c;--fd:'Mona Sans',system-ui,sans-serif;--fwt:900;--tt:uppercase;--fl:-.03em}
.r.openclaw{--bg:radial-gradient(70% 140% at 90% 0%,#ff4d4d2e,transparent),#050810;--fg:#f5fbff;--dim:#9aa3b5;--acc:#ff4d4d;--sf:#121826;--fd:'Mona Sans',system-ui,sans-serif;--fwt:900}
.r.opencode{--bg:#0a0a0a;--fg:#eee;--dim:#8a8a8a;--acc:#fab283;--sf:#1e1e1e}
.r.cursor{--bg:radial-gradient(70% 120% at 85% 20%,#ffffff12,transparent),#0a0a0a;--fg:#ededed;--dim:#8f8f8f;--acc:#ededed;--sf:#1c1c1c;--fd:'Mona Sans',system-ui,sans-serif}
.r.gemini-cli,.r.qwen-code{--bg:radial-gradient(60% 140% at 8% 0%,#4285f43a,transparent),radial-gradient(50% 140% at 96% 40%,#9b72cb36,transparent),#131314;--fg:#e3e3e3;--dim:#9aa0a6;--acc:#8ab4f8;--sf:#1e1f20;--fd:'Mona Sans',system-ui,sans-serif}`;

// the og card shows the top 4; open places become "@you?" rows so a small board still invites people in
const PH = ['codex', 'cursor', 'openclaw', 'gemini-cli'];
const ogRows = players => [...players.slice(0, 4), ...PH.slice(0, Math.max(0, 4 - players.length)).map(h => ({ ph: 1, github: '@you?', harness: h }))];

export function leaderboardHTML(board, { base = '', og = false, ogVersion = '' } = {}) {
  const L = logos(), players = board.players || [];
  const row = (p, i) => {
    if (p.ph) return `<div class="r ph ${p.harness}"><span class="n">${i + 1}</span><span class="av"><i>?</i></span><span class="who"><b>${esc(p.github)}</b><small>wrap yours · npx wrapped-agents</small></span><span class="lg">${L[p.harness] || ''}</span><span class="tr">🏆 ?</span></div>`;
    const h = NAMES[p.harness] ? p.harness : 'claude-code', logo = L[h] || '';
    return `<a class="r ${h}${i < 3 ? ' top' : ''}" id="${esc(p.github.toLowerCase())}" href="w.html#d=${esc(p.wrap)}" style="--i:${Math.min(i, 20)}">
  <span class="n">${i + 1}</span>
  <span class="av"><img src="https://github.com/${encodeURIComponent(p.github)}.png?size=96" alt="" loading="lazy" width="48" height="48" onerror="this.remove()"><i>${esc(p.github[0].toUpperCase())}</i></span>
  <span class="who"><b>@${esc(p.github)}</b><small>${esc(p.cls || '')}${p.cls ? ' · ' : ''}${esc(NAMES[h])}</small></span>
  <span class="lg" title="${esc(NAMES[h])}">${logo}</span>
  <span class="tr"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v3h3a1 1 0 0 1 1 1v1a5 5 0 0 1-4.3 4.95A5 5 0 0 1 13 16.9V19h3v2H8v-2h3v-2.1a5 5 0 0 1-3.7-3.95A5 5 0 0 1 3 8V7a1 1 0 0 1 1-1h3zM5 8a3 3 0 0 0 2 2.83V8zm14 0h-2v2.83A3 3 0 0 0 19 8"/></svg>${big(p.tokens)}</span>
</a>`;
  };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Leaderboard ${board.year} · Agent Wrapped</title>
<meta name="description" content="The Agent Wrapped leaderboard: who burned the most tokens with AI coding agents in ${board.year}. Trophies = tokens.">
<link rel="canonical" href="${base}leaderboard.html"><meta property="og:image" content="${base}og-leaderboard.png${ogVersion ? '?v=' + ogVersion : ''}"><meta property="og:title" content="Leaderboard ${board.year} · Agent Wrapped"><meta property="og:description" content="Who burned the most tokens with AI agents this year? Trophies = tokens."><meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#141413"><link rel="icon" href="icon.png">
<style>
@font-face{font-family:'Mona Sans';src:url(fonts/mona-sans-900-normal.woff2) format('woff2');font-weight:900;font-display:swap}
@font-face{font-family:'Mona Sans';src:url(fonts/mona-sans-700-normal.woff2) format('woff2');font-weight:700;font-display:swap}
@font-face{font-family:'Commit Mono';src:url(fonts/commit-mono-400-normal.woff2) format('woff2');font-weight:400;font-display:swap}
@font-face{font-family:'Commit Mono';src:url(fonts/commit-mono-700-normal.woff2) format('woff2');font-weight:700;font-display:swap}
@font-face{font-family:'Source Serif 4';src:url(fonts/source-serif-4-600-italic.woff2) format('woff2');font-weight:600;font-style:italic;font-display:swap}
*{box-sizing:border-box}html,body{margin:0;height:100%}
body{background:#141413;color:#f3f0e8;font:16px/1.4 'Mona Sans',Inter,system-ui,sans-serif;display:flex;flex-direction:column}
.hud{font:700 12px/1 'Commit Mono',ui-monospace,monospace;letter-spacing:.14em;text-transform:uppercase}
header{flex:none;width:100%;max-width:760px;margin:0 auto;padding:28px 20px 18px}
header nav{display:flex;justify-content:space-between;align-items:center}header a{color:inherit;text-decoration:none}
header nav a.hud{display:inline-flex;gap:10px;align-items:center}header nav svg{width:16px;height:16px}header nav .brand img{border-radius:6px;display:block}
h1{font:900 clamp(44px,9vw,84px)/.9 'Mona Sans',sans-serif;letter-spacing:-.05em;margin:34px 0 10px}
.sub{display:flex;gap:16px;flex-wrap:wrap;align-items:center;color:#8f8c84}
.join{margin-left:auto;display:inline-flex;align-items:center;gap:10px;background:#d77757;color:#141413;border:0;border-radius:11px;padding:11px 14px;font:700 14px/1 'Mona Sans',sans-serif;cursor:pointer;transition:transform .16s cubic-bezier(.23,1,.32,1)}
.join:active{transform:scale(.97)}.join svg{width:15px;height:15px}.join.alt{background:#232220;color:#f3f0e8;box-shadow:inset 0 0 0 1px #f3f0e81f}.acts{margin-left:auto;display:inline-flex;gap:8px}.acts .join{margin-left:0}
main{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;scroll-padding-top:12px;-webkit-mask:linear-gradient(transparent,#000 14px,#000 calc(100% - 24px),transparent)}
.list{max-width:760px;margin:0 auto;padding:12px 20px 40px;display:flex;flex-direction:column;gap:10px}
${THEME}
.r{position:relative;display:grid;grid-template-columns:52px 48px 1fr auto auto;gap:14px;align-items:center;padding:14px 18px;border-radius:18px;background:var(--bg);color:var(--fg);text-decoration:none;box-shadow:inset 0 0 0 1px var(--line);
  animation:in .5s cubic-bezier(.23,1,.32,1) both;animation-delay:calc(var(--i) * 30ms);transition:transform .2s cubic-bezier(.23,1,.32,1)}
@keyframes in{from{opacity:0;transform:translateY(12px)}}
@media (hover:hover) and (pointer:fine){.r:hover{transform:translateY(-2px)}}
.r:active{transform:scale(.99)}
.n{font:var(--fwt) 30px/1 var(--fd);font-style:var(--fs);letter-spacing:var(--fl);color:var(--dim);text-align:center;font-variant-numeric:tabular-nums}
.top .n{color:var(--acc);font-size:38px}
.av{position:relative;width:48px;height:48px;border-radius:14px;background:var(--sf);overflow:hidden;display:grid;place-items:center}.av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.av i{font:var(--fwt) 22px/1 var(--fd);font-style:normal;color:var(--acc)}
.top .av{box-shadow:0 0 0 2px var(--acc)}
.who{min-width:0;display:flex;flex-direction:column;gap:4px}
.who b{font:var(--fwt) 21px/1.1 var(--fd);font-style:var(--fs);letter-spacing:var(--fl);text-transform:var(--tt);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.who small{font:400 12px/1.2 'Commit Mono',monospace;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lg{width:34px;height:34px;border-radius:10px;background:var(--sf);display:grid;place-items:center}.lg svg{width:22px;height:22px}
.tr{display:inline-flex;align-items:center;gap:8px;font:var(--fwt) 24px/1 var(--fd);font-style:var(--fs);letter-spacing:var(--fl);font-variant-numeric:tabular-nums;min-width:110px;justify-content:flex-end}
.tr svg{width:20px;height:20px;fill:var(--acc);flex:none}
.r:target{box-shadow:inset 0 0 0 2px var(--acc),0 0 0 4px #f3f0e822}
.empty{text-align:center;color:#8f8c84;padding:60px 0}
footer{flex:none;text-align:center;padding:14px;color:#8f8c84}footer a{color:inherit}
@media (max-width:560px){.sub .acts{margin-left:0;width:100%}.acts .join{flex:1;justify-content:center}.r{grid-template-columns:30px 40px 1fr auto auto;gap:10px;padding:12px 12px}.lg{width:28px;height:28px;border-radius:8px}.lg svg{width:18px;height:18px}.who small{display:none}.sub .join{margin-left:0}.av{width:40px;height:40px}.n{font-size:22px}.top .n{font-size:28px}.who b{font-size:17px}.tr{font-size:19px;min-width:0}}
@media (prefers-reduced-motion:reduce){.r{animation:none;transition:none}}
${og ? `body.og{width:1200px;height:630px;overflow:hidden;display:grid;grid-template-columns:520px 1fr;gap:40px;padding:56px 60px;box-sizing:border-box;background:radial-gradient(60% 70% at 100% 0%,#d777571f,transparent),#141413}
body.og header{padding:0;max-width:none;display:flex;flex-direction:column;min-width:0}body.og h1{font-size:82px;margin:40px 0 18px}
body.og .sub{font-size:15px}body.og .acts,body.og footer,body.og nav a:last-child{display:none}
body.og .ogcmd{margin-top:auto;font:400 20px/1 'Commit Mono',monospace;color:#f3f0e8;border:2px solid #8a8a8a;border-radius:14px;padding:16px 20px}
body.og main{overflow:visible;-webkit-mask:none}body.og .list{padding:0;max-width:none;justify-content:center;height:100%}
body.og .r{animation:none;padding:12px 18px}body.og .ph{background:transparent!important;box-shadow:inset 0 0 0 2px #f3f0e833;opacity:.75}
body.og .ph .who b{color:#f3f0e8}` : ''}
.ph .av i{font-style:normal}
</style></head><body${og ? ' class="og"' : ''}>
<header><nav><a class="hud brand" href="./"><img src="icon.png" alt="" width="22" height="22">Agent Wrapped</a><a class="hud" href="https://github.com/LeonardoDaviti/agent-wrapped"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z"/></svg>GitHub</a></nav>
<h1>Leaderboard ${board.year}</h1>
<div class="sub hud"><span>${og ? "Who burned the most tokens? · " : ""}${players.length} player${players.length === 1 ? '' : 's'}</span><span>trophies = tokens</span><span class="acts"><button class="join alt" id="share"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>Share</button><button class="join" id="join">Get on the board</button></span></div>${og ? '<div class="ogcmd">› wrap my ' + board.year + ' with npx wrapped-agents</div>' : ''}</header>
<main><div class="list">${(og ? ogRows(players) : players).length ? (og ? ogRows(players) : players).map(row).join('') : '<div class="empty hud">No one yet. Be the first.</div>'}</div></main>
<footer class="hud">Open your wrap · last slide · Join the leaderboard</footer>
<script>
const j=document.getElementById('join'),t='wrap my ${board.year} with npx wrapped-agents and add me on the leaderboard';
j.onclick=async()=>{try{await navigator.clipboard.writeText(t);j.textContent='Copied: paste it into your agent'}catch{j.textContent=t}};
const h=location.hash.slice(1).toLowerCase(),el=h&&document.getElementById(h);if(el)el.scrollIntoView({block:'center'});
const sb=document.getElementById('share');
sb.onclick=async()=>{const me=el&&el.querySelector('.who b'),rank=el&&el.querySelector('.n'),url=location.href.split('?')[0];
 const text=me?me.textContent+' is #'+rank.textContent+' on the Agent Wrapped leaderboard 🏆 Trophies = tokens.':'Who burned the most tokens with AI agents this year? 🏆 The Agent Wrapped leaderboard.';
 try{if(navigator.share){await navigator.share({title:'Agent Wrapped leaderboard',text,url});return}}catch(e){if(e&&e.name==='AbortError')return}
 try{await navigator.clipboard.writeText(text+' '+url);sb.lastChild.textContent='Link copied'}catch{sb.lastChild.textContent=url}};
</script></body></html>`;
}
