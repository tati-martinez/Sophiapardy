import { LIMITS, clean, newGame, act, view, normBoard, blankBoard, blankRound, starter, toText, fromText, filled, countFilled } from './game.js';

const $ = s => document.querySelector(s), app = $('#app'), dlg = $('#dlg');
const esc = x => String(x ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const pts = n => String(n).replace('-', '−');
const store = {
  get(k, d, s = 'localStorage') { try { const v = window[s].getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v, s = 'localStorage') { try { v == null ? window[s].removeItem(k) : window[s].setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
const newId = () => Math.random().toString(36).slice(2, 10);

// ---- screen drawing: keeps whatever someone is typing when the page redraws
let last = '';
function draw(html) {
  if (html === last) return; last = html;
  const act = document.activeElement?.id, typed = {}; let sel;
  app.querySelectorAll('input:not([type=checkbox]),textarea').forEach(e => { if (e.id && e.value !== e.defaultValue) typed[e.id] = e.value; });
  try { sel = [document.activeElement.selectionStart, document.activeElement.selectionEnd]; } catch {}
  const sx = [...app.querySelectorAll('.scroll,.scores')].map(e => e.scrollLeft);
  app.innerHTML = html;
  app.querySelectorAll('.scroll,.scores').forEach((e, i) => e.scrollLeft = sx[i] || 0);
  for (const id in typed) { const e = document.getElementById(id); if (e) e.value = typed[id]; }
  if (act) { const e = document.getElementById(act); e?.focus({ preventScroll: true }); try { e.setSelectionRange(...sel); } catch {} }
}
function toast(msg, undo) {
  const d = document.createElement('div'); d.textContent = msg;
  if (undo) { const b = document.createElement('button'); b.textContent = 'Undo'; b.onclick = () => { undo(); d.remove(); }; d.append(b); }
  $('#toast').replaceChildren(d); setTimeout(() => d.remove(), undo ? 8000 : 4500);
}
function dialog(html) { dlg.innerHTML = `<div class="stack">${html}</div>`; if (!dlg.open) dlg.showModal(); }
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

// ---- sound
let ac, muted = store.get('qb-mute', false);
document.addEventListener('pointerdown', () => { try { ac ||= new AudioContext(); ac.resume(); } catch {} }, { capture: true });
function beep(...notes) {
  if (!ac || muted) return;
  notes.forEach((f, i) => { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * .12; o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(.25, t); g.gain.exponentialRampToValueAtTime(.001, t + .22); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + .24); });
}

// ---- boards, kept in this browser
let boards = store.get('qb-boards', null); if (!Array.isArray(boards) || !boards.length) boards = [{ id: newId(), ...starter() }];
let placing = false, snowOn = store.get('qb-snow', true);
let cur = store.get('qb-cur', boards[0].id), round = 0, online = false, saveOk = true;
const board = () => boards.find(b => b.id === cur) || boards[0];
function keep() { const ok = store.set('qb-boards', boards) && store.set('qb-cur', cur); if (!ok && saveOk) toast('This browser isn’t saving boards. Use “Copy or paste” to keep a copy.'); saveOk = ok; }
function risky(msg, fn) { const old = JSON.stringify(boards), oc = cur; fn(); keep(); editor(); toast(msg, () => { boards = JSON.parse(old); cur = oc; keep(); editor(); }); }

function editor() {
  const b = board(); cur = b.id; round = Math.min(round, b.rounds.length - 1);
  const r = b.rounds[round], rows = r.cats[0].clues.length, live = store.get('qb-host', null), solo = store.get('qb-solo', null);
  document.title = 'Quiz board';
  draw(`<header class="top"><div class="wrap"><h1>Quiz board</h1>
  ${online ? `<form class="join" data-form="goto"><input id="jcode" aria-label="Game code" placeholder="Game code" maxlength="4" autocomplete="off" required><button>Join a game</button></form>` : ''}</div></header>
  <div class="wrap">
  <input class="name" id="title" aria-label="Board name" maxlength="80" value="${esc(b.title)}">
  <div class="row bar">
    ${online ? '<button class="go" data-do="live">Host a live game</button>' : ''}<button class="${online ? '' : 'go'}" data-do="solo">Play on one screen</button>
    ${live && online ? `<button data-do="rehost">Return to game ${esc(live.code)}</button>` : ''}${solo ? '<button data-do="resume">Resume one-screen game</button>' : ''}
    <span class="sp"></span>
    <select id="pickb" aria-label="Choose a board">${boards.map(x => `<option value="${x.id}"${x === b ? ' selected' : ''}>${esc(x.title)}</option>`).join('')}</select>
    <button data-do="newb">New</button><button data-do="dupb">Duplicate</button><button data-do="delb">Delete</button><button data-do="text">Copy or paste</button><button data-do="snow" aria-pressed="${snowOn}">${snowOn ? 'Snow on' : 'Snow off'}</button>
  </div>
  <div class="row bar tabs">${b.rounds.length > 1 ? b.rounds.map((_, i) => `<button data-do="round" data-i="${i}" aria-pressed="${i === round}">Round ${i + 1}</button>`).join('') + '<button data-do="delround">Remove round 2</button>' : '<button data-do="addround">Add a second round</button>'}
    <button data-do="addcat"${r.cats.length >= LIMITS.cats ? ' disabled' : ''}>Add category</button><button data-do="addrow"${rows >= LIMITS.rows ? ' disabled' : ''}>Add row</button><button data-do="delrow"${rows < 2 ? ' disabled' : ''}>Remove last row</button><button class="go" data-do="place">Add Sophia’s Double</button></div>
  ${placing ? '<div class="row hint" role="status"><span>Choose the tile to hide Sophia’s Double behind. Choose a tile that already has it to take it off.</span><span class="sp"></span><button data-do="lucky">Pick one at random</button><button data-do="place">Cancel</button></div>' : ''}
  <div class="scroll"><div class="grid edit${placing ? ' placing' : ''}" style="--n:${r.cats.length}">
    ${r.cats.map((c, i) => `<div class="cat"><input id="cat${round}-${i}" data-cat="${i}" aria-label="Category ${i + 1} name" maxlength="60" value="${esc(c.name)}">${r.cats.length > 1 ? `<button data-do="delcat" data-i="${i}" aria-label="Remove category ${esc(c.name)}">✕</button>` : ''}</div>`).join('')}
    ${Array.from({ length: rows }, (_, ri) => r.cats.map((c, ci) => { const k = c.clues[ri]; return `<button class="tile${filled(k) ? '' : ' empty'}" data-do="clue" data-c="${ci}" data-r="${ri}" id="t${ci}-${ri}"><b>${k.v}${k.w ? '<i>Double</i>' : ''}</b><span>${esc(k.q) || 'Add a clue'}</span><em>${esc(k.a)}</em></button>`; }).join('')).join('')}
  </div></div>
  <div class="finalcard"><h2>Final round</h2>
    <label class="fld">Category<input id="fcat" data-final="cat" maxlength="60" value="${esc(b.final.cat)}"></label>
    <label class="fld">Clue<input id="fq" data-final="q" maxlength="600" value="${esc(b.final.q)}"></label>
    <label class="fld">Answer<input id="fa" data-final="a" maxlength="300" value="${esc(b.final.a)}"></label>
    <p class="note" style="grid-column:1/-1">Leave the clue and answer empty to skip the final round.</p></div>
  <p class="note" style="margin-block:18px 16vh">Select any tile to edit it. Changes save automatically in this browser only, so use “Copy or paste” to move a board to another device.</p></div>`);
}
function putDouble(c, r) {
  const cat = board().rounds[round].cats[c], k = cat.clues[r]; k.w = !k.w; placing = false; keep(); editor();
  toast(k.w ? `Sophia’s Double is behind ${cat.name || 'this category'}, ${k.v}.${filled(k) ? '' : ' Add a clue there, or it won’t be played.'}` : 'Sophia’s Double removed from that tile.');
}
let at = null;
function clueDialog(c, r) {
  at = { c, r }; const cat = board().rounds[round].cats[c], k = cat.clues[r];
  dialog(`<h2>${esc(cat.name)}, ${k.v}</h2>
  <label class="fld">Clue shown to players<textarea id="kq" data-k="q" maxlength="600">${esc(k.q)}</textarea></label>
  <label class="fld">Answer<input id="ka" data-k="a" maxlength="300" value="${esc(k.a)}"></label>
  <label class="fld">Points<input id="kv" data-k="v" type="number" min="1" max="100000" value="${k.v}"></label>
  <label class="chk"><input type="checkbox" id="kw" data-k="w"${k.w ? ' checked' : ''}> Sophia’s Double: one player wagers and answers alone</label>
  <div class="row"><button data-do="step" data-d="-1">Previous</button><button data-do="step" data-d="1">Next clue</button><span class="sp"></span><button data-do="clear">Clear</button><button class="go" data-do="close">Done</button></div>`);
  $('#kq').focus();
}
dlg.addEventListener('close', () => { if (at) { const id = `t${at.c}-${at.r}`; at = null; editor(); document.getElementById(id)?.focus(); } });
function textDialog() {
  dialog(`<h2>Copy or paste a board</h2><p>Copy these rows into Excel or Google Sheets to edit or keep them. To bring a board in, paste rows with the same six columns and choose “Load as new board”.</p>
  <textarea class="tsv" id="tsv" aria-label="Board as rows">${esc(toText(board()))}</textarea>
  <div class="row"><button data-do="copytext">Copy</button><button class="go" data-do="loadtext">Load as new board</button><span class="sp"></span><button data-do="close">Close</button></div>`);
}

// ---- playing -------------------------------------------------------------
let role = null, V = null, solo = null, ws = null, code = '', openAt = 0, openT, pressed = false, dead = false, retry = 0, buzzAt = 0, lastSeq = 0, timerT, offline = false, beat;
const link = q => location.origin + location.pathname + q;
function send(o) {
  if (solo) {
    if (o.do === 'add') o.newId = newId();
    const bad = act(solo, { role: 'host' }, o); if (bad) toast(bad);
    store.set('qb-solo', solo.phase === 'over' ? null : solo); return show(view(solo, 'host'));
  }
  if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'act', ...o })); else toast('Not connected. Trying again…');
}
function connect(name) {
  clearInterval(beat); dead = false;
  const w = ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/rooms/${code}/ws`);
  let pong = Date.now();
  w.onopen = () => {
    retry = 0; const mine = store.get('qb-me-' + code, {}, 'sessionStorage');
    w.send(JSON.stringify({ t: 'hello', role, name, key: role === 'host' ? store.get('qb-host', {})?.key : mine.key }));
    beat = setInterval(() => { if (Date.now() - pong > 45000) return w.close(); w.send('ping'); }, 15000);
  };
  w.onmessage = e => {
    pong = Date.now(); if (e.data === 'pong') return;
    const m = JSON.parse(e.data);
    if (m.t === 'view') { offline = false; show(m.v); }
    else if (m.t === 'you') store.set('qb-me-' + code, { key: m.key }, 'sessionStorage');
    else if (m.t === 'error') toast(m.msg);
    else if (m.t === 'denied') { dead = true; w.close(); if (role === 'player') { store.set('qb-me-' + code, null, 'sessionStorage'); joinForm(m.msg); } else ended(m.msg); }
    else if (m.t === 'gone') { dead = true; w.close(); if (role === 'host') store.set('qb-host', null); ended(m.msg || `There’s no game with the code ${code}. It may have finished, or the code may be mistyped.`); }
  };
  w.onclose = () => { if (w !== ws) return; clearInterval(beat); if (dead) return; offline = true; if (V) paint(); setTimeout(() => connect(name), Math.min(8000, 500 * 2 ** retry++)); };
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && offline && ws?.readyState === 3 && !dead) retry = 0; });
const ended = msg => { V = null; draw(`<div class="pl"><div class="body"><h2>No game here</h2><p>${esc(msg)}</p><a class="btn" href="./">Go to the start page</a></div></div>`); };
function joinForm(msg) {
  V = null; draw(`<form class="pl" data-form="join"><div class="body"><h1 style="font-size:40px">Join the quiz</h1><p class="code">${esc(code)}</p>${msg ? `<p role="alert"><b>${esc(msg)}</b></p>` : ''}
  <input id="pname" aria-label="Your name or team name" placeholder="Your name or team name" maxlength="24" autocomplete="off" required><button class="go" style="width:100%;min-height:56px;font-size:20px">Join</button></div></form>`); $('#pname')?.focus();
}
function show(v) {
  const c = v.clue, prev = V; V = v;
  if (c?.buzz && v.phase === 'clue' && (v.seq !== lastSeq || prev?.clue?.buzz !== c.buzz)) {
    buzzAt = Date.now(); if (prev && !c.w && (role !== 'player' || c.buzz === v.me)) beep(660, 880);
    clearTimeout(timerT); if (v.set.timer && role !== 'player') timerT = setTimeout(() => { if (V?.clue?.buzz === c.buzz) beep(220, 180); }, v.set.timer * 1000);
  }
  if (!c?.buzz) clearTimeout(timerT);
  clearTimeout(openT); openAt = c?.open ? Date.now() + c.wait : 0;
  if (c?.open && c.wait) openT = setTimeout(() => { if (V) paint(); }, c.wait + 5);
  const won = role === 'player' && c?.buzz === v.me && prev?.clue?.buzz !== v.me && !c.w;
  lastSeq = v.seq; snowOn = v.set.snow !== false; setSnow(snowOn);
  const fx = before(prev, v); paint(); if (fx) after(prev, v, fx); if (won) wonFx(); if (!c?.open) pressed = false;
}
const ready = c => c.open && Date.now() >= openAt;
const nm = id => esc(V.players.find(p => p.id === id)?.name || 'Someone');
const btn = (d, t, cls = '', x = '') => `<button class="${cls}" data-act="${d}" ${x}>${t}</button>`;
function paint() {
  draw((offline ? '<div class="off-line" role="status">Connection lost. Reconnecting…</div>' : '') + (role === 'player' ? playerView(V) : stage(V)));
  const t = $('.time'); if (t) { t.style.animationDuration = V.set.timer + 's'; t.style.animationDelay = (buzzAt - Date.now()) + 'ms'; }
}
const tile = (host, k, c, r, name) => host && !k.off ? `<button class="tile" data-act="pick" data-c="${c}" data-r="${r}" aria-label="${esc(name)} for ${k.v}">${k.v}</button>` : `<div class="tile${k.off ? ' off' : ''}" data-c="${c}" data-r="${r}">${k.off ? '' : k.v}</div>`;
const grid = (v, host) => `<div class="grid" style="--n:${v.cats.length}">${v.cats.map(c => `<div class="cat" lang="en">${esc(c.name)}</div>`).join('')}${v.cats[0].clues.map((_, r) => v.cats.map((c, i) => tile(host, c.clues[r], i, r, c.name)).join('')).join('')}</div>`;
const qhtml = q => `<p class="q${(q || '').length > 90 ? ' long' : ''}">${esc(q)}</p>`;
const ranked = v => [...v.players].sort((a, b) => b.score - a.score);

function clueHtml(v) {
  const c = v.clue;
  if (v.phase === 'wager') return `<div class="clue"><p class="wild">Sophia’s Double</p><p class="st">${v.control ? `${nm(v.control)} is choosing a wager, up to ${v.max}` : 'Who picked this one?'}</p></div>`;
  const l = c.last, st = c.buzz ? `<mark>${nm(c.buzz)}${c.w ? ` is playing for ${c.wager}` : ' buzzed first'}</mark>` : l && (c.shown || !c.open) ? `${nm(l.id)}: ${l.ok ? '+' : '−'}${l.v}` : c.shown ? '' : c.open && !solo && !ready(c) ? 'Get ready to buzz…' : c.open ? (solo ? (l ? `Not right, ${nm(l.id)}. Anyone else?` : '') : l ? `<mark>Not right, ${nm(l.id)}. Buzz in!</mark>` : '<mark>Buzz in!</mark>') : '';
  return `<div class="clue">${c.buzz && !c.shown && v.set.timer ? '<i class="time"></i>' : ''}<p class="from">${esc(c.cat)} for ${c.wager ?? c.v}</p>${qhtml(c.q)}${c.shown ? `<p class="a">${esc(c.a) || 'No answer written'}</p>` : ''}<p class="st">${st}</p></div>`;
}
function finalHtml(v, host) {
  const f = v.final, ph = v.phase;
  const rows = v.players.map(p => { const e = f.e[p.id] || {}, id = `data-id="${p.id}"`;
    let x = '';
    if (ph === 'finalWager') x = host && (solo || p.manual) ? `<form data-form="fw" ${id}><input id="fw${p.id}" type="number" inputmode="numeric" min="0" max="${v.maxes[p.id]}" placeholder="0 to ${v.maxes[p.id]}" aria-label="Wager for ${esc(p.name)}" value="${e.n ?? ''}"><button>Set</button></form>` : e.wagered ? 'Wager in' : 'Thinking…';
    else if (ph === 'finalClue') x = p.manual ? 'Answering out loud or on paper' : e.answered ? 'Answer in' : 'Writing…';
    else if (e.done) x = `${e.text ? `“${esc(e.text)}” ` : ''}${e.ok ? 'Right, +' : 'Wrong, −'}${e.n || 0}`;
    else x = host ? `${solo ? '' : `<span>${[e.text ? `“${esc(e.text)}”` : p.manual ? '' : 'No answer', `wagered ${e.n || 0}`].filter(Boolean).join(', ')}</span>`}${btn('fjudge', 'Right', 'yes', `${id} data-ok="1"`)}${btn('fjudge', 'Wrong', 'no', id)}` : 'Waiting for the host';
    return `<div><b>${esc(p.name)}</b><span class="sp"></span>${x}</div>`; }).join('');
  return `<div class="clue"><p class="from">Final round</p>${ph === 'finalWager' ? `<p class="q">${esc(f.cat) || 'One last clue'}</p>` : qhtml(f.q)}${f.shown ? `<p class="a">${esc(f.a)}</p>` : ''}<div class="rows">${rows}</div></div>`;
}
function overHtml(v) {
  const r = ranked(v), top = r[0]?.score, win = r.filter(p => p.score === top), max = Math.max(1, ...r.map(p => p.score));
  const h = p => Math.max(34, 100 * p.score / max);
  const o = r.length > 2 ? [r[1], r[0], r[2]] : r.slice(0, 3);
  return `<div class="clue"><p class="q">${win.length > 1 ? `It’s a tie: ${win.map(p => esc(p.name)).join(' and ')}` : `${esc(r[0]?.name)} wins!`}</p><div class="podium">${o.map(p => `<div style="height:${h(p)}%"><b>${pts(p.score)}</b>${esc(p.name)}</div>`).join('')}</div></div>`;
}
let qrSvg = '';
async function makeQr() {
  try { await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'qrcode.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
    const q = window.qrcode(0, 'M'); q.addData(link('?join=' + code)); q.make(); qrSvg = q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }).replace('<svg', '<svg role="img" aria-label="QR code to join"'); if (V) paint(); } catch {}
}
function lobby(v, host) {
  return `<div class="lobby">${solo ? '' : `<div class="how"><p>Go to <b>${esc(location.host + location.pathname.replace(/\/$/, ''))}</b> and enter</p><p class="big">${esc(code)}</p>${qrSvg}</div>`}
  <div><h2>${v.players.length ? (v.players.length === 1 ? '1 player ready' : v.players.length + ' players ready') : solo ? 'Who’s playing?' : 'Waiting for players'}</h2>
  <div class="who">${v.players.map(p => `<span>${esc(p.name)}${p.on ? '' : ' (away)'}${host ? `<button data-act="remove" data-id="${p.id}" aria-label="Remove ${esc(p.name)}">✕</button>` : ''}</span>`).join('')}</div>
  ${host ? `<form class="row" data-form="add"><input id="addp" maxlength="24" autocomplete="off" aria-label="Player or team name" placeholder="${solo ? 'Player or team name' : 'Add someone without a device'}" required><button>Add</button></form>
  ${solo ? '' : `<label class="chk">Buzzers open <select data-set="lock" style="width:auto">${[[3500, '3.5 seconds after the clue'], [0, 'as soon as the clue appears'], ['', 'when I open them']].map(([n, t]) => `<option value="${n}"${String(v.set.lock ?? '') === String(n) ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`}
  <label class="chk" style="margin-top:8px">Answer countdown <select data-set="timer" style="width:auto">${[0, 5, 10, 15, 30].map(n => `<option value="${n}"${n === v.set.timer ? ' selected' : ''}>${n ? n + ' seconds' : 'Off'}</option>`).join('')}</select></label>
  <div class="row" style="margin-top:12px"><button class="go" data-act="start"${v.players.length ? '' : ' disabled'}>Start the game</button>${solo ? '' : `<a class="btn" href="?screen=${code}" target="_blank" rel="noopener">Open the big screen</a>`}</div>
  ${solo ? '' : '<p class="note" style="margin-top:12px">Show or share the big screen. This host page has the controls. Neither one shows an answer until you choose “Show the answer”.</p>'}` : ''}</div></div>`;
}
function hostBar(v) {
  const c = v.clue, ph = v.phase; let a = '';
  if (ph === 'board') { const left = v.cats.some(k => k.clues.some(x => !x.off)), nx = v.round + 1 < v.rounds ? 'Go to round 2' : v.hasFinal ? 'Go to the final round' : 'Finish the game';
    a = `<span>${v.control ? `<b>${nm(v.control)}</b> chooses next` : 'Pick a tile to begin'}</span><span class="sp"></span>${btn('next', nx, left ? '' : 'go')}`; }
  if (ph === 'wager') a = `${v.players.map(p => btn('control', esc(p.name), v.control === p.id ? 'go' : '', `data-id="${p.id}"`)).join('')}${v.control ? `<form class="row" data-form="wager" data-id="${v.control}"><input id="wg" type="number" inputmode="numeric" min="0" max="${v.max}" style="width:9em" placeholder="Up to ${v.max}" aria-label="Wager" required><button class="go">Show clue</button></form>` : ''}`;
  if (ph === 'clue') {
    if (c.shown && !c.buzz) a = btn('back', 'Back to the board', 'go');
    else if (c.buzz) a = `<b>${nm(c.buzz)}</b>${btn('judge', `Right, +${c.wager ?? c.v}`, 'yes', 'data-ok="1"')}${btn('judge', `Wrong, −${c.wager ?? c.v}`, 'no')}<span class="sp"></span>${c.shown ? '' : btn('reveal', 'Show the answer')}`;
    else a = `${solo ? '<span>Who’s answering?</span>' : c.open && !ready(c) ? `<span>Buzzers open in a moment</span>${btn('open', 'Open buzzers now', 'go')}` : c.open ? btn('close', 'Close buzzers') : btn('open', 'Open buzzers', 'go')}${v.players.filter(p => (solo || p.manual) && !c.tried.includes(p.id)).map(p => btn('choose', esc(p.name), '', `data-id="${p.id}"`)).join('')}<span class="sp"></span>${btn('reveal', 'Show the answer')}`;
  }
  if (ph === 'finalWager') a = `<span>${v.players.filter(p => v.final.e[p.id]?.wagered).length} of ${v.players.length} wagers in. Missing wagers count as 0.</span><span class="sp"></span>${btn('fshow', 'Show the final clue', 'go')}`;
  if (ph === 'finalClue') a = `<span class="sp"></span>${btn('flock', 'Time’s up', 'go')}`;
  if (ph === 'finalReveal') { const done = v.players.every(p => v.final.e[p.id]?.done); a = `<span class="sp"></span>${v.final.shown ? '' : btn('freveal', 'Show the answer', done ? 'go' : '')}${btn('end', 'Show the winner', done && v.final.shown ? 'go' : '')}`; }
  if (ph === 'over') a = `${btn('again', 'Play again with the same players', 'go')}`;
  return `<div class="host"><div class="row">${a}</div></div>`;
}
function stage(v) {
  const host = role === 'host', ph = v.phase, c = v.clue; document.title = (host && !solo ? 'Host: ' : '') + v.title;
  const mid = ph === 'lobby' ? lobby(v, host) : ph === 'board' ? grid(v, host) : ph === 'over' ? overHtml(v) : ph.startsWith('final') ? finalHtml(v, host) : clueHtml(v);
  return `<div class="play${host ? ' h' : ''}"><div class="head"><h1>${esc(v.title)}</h1>${v.rounds > 1 && ph === 'board' ? `<b>Round ${v.round + 1}</b>` : ''}<span class="sp"></span>
  ${!solo && ph !== 'lobby' ? `<span class="code" title="Game code">${esc(code)}</span>` : ''}
  ${host ? `${btn('undo', 'Undo', '', v.canUndo ? '' : 'disabled')}<button data-do="mute" aria-pressed="${muted}">${muted ? 'Sound off' : 'Sound on'}</button><button data-do="snow" aria-pressed="${snowOn}">${snowOn ? 'Snow on' : 'Snow off'}</button><button data-do="leave">Exit</button>` : ''}</div>
  <div class="mid">${mid}</div>
  ${ph === 'lobby' ? '' : `<div class="scores">${v.players.map(p => { const cls = [c?.buzz === p.id ? 'on' : '', v.control === p.id && ph === 'board' ? 'ctl' : '', !p.on || c?.tried?.includes(p.id) ? 'out' : ''].join(' '); const x = `<b>${pts(p.score)}</b><span>${esc(p.name)}${p.on ? '' : ' (away)'}</span>`; return host ? `<button class="${cls}" data-do="player" data-id="${p.id}" aria-label="Edit ${esc(p.name)}, ${p.score} points">${x}</button>` : `<div class="${cls}">${x}</div>`; }).join('')}</div>`}
  ${host && ph !== 'lobby' ? hostBar(v) : ''}</div>`;
}
function playerView(v) {
  const me = v.players.find(p => p.id === v.me); if (!me) return '';
  const c = v.clue, f = v.final, e = f?.e[me.id] || {}, ph = v.phase; document.title = me.name + ' in ' + v.title; let b = '';
  const wform = (kind, n) => `<form data-form="${kind}"><input id="pw" type="number" inputmode="numeric" min="0" max="${v.myMax}" placeholder="0 to ${v.myMax}" aria-label="Your wager" value="${n ?? ''}" required><button class="go">${n != null ? 'Change wager' : 'Place wager'}</button></form>`;
  if (ph === 'lobby') b = `<h2>You’re in, ${esc(me.name)}</h2><p>The game starts when the host is ready.</p>`;
  else if (ph === 'board') b = `<h2>${v.control === me.id ? 'Your pick' : 'Next clue coming up'}</h2><p>${v.control === me.id ? 'Tell the host a category and points.' : v.control ? nm(v.control) + ' is choosing.' : 'Watch the board.'}</p>`;
  else if (ph === 'wager') b = v.control === me.id ? `<h2>Sophia’s Double!</h2><p>${esc(c.cat)}. How much will you risk?</p>${wform('wager')}` : `<h2>Sophia’s Double</h2><p>${v.control ? nm(v.control) + ' is choosing a wager.' : 'Hold on.'}</p>`;
  else if (ph === 'clue') {
    const mine = c.buzz === me.id, out = c.tried.includes(me.id);
    b = `<p><b>${esc(c.cat)} for ${c.wager ?? c.v}</b></p><p class="q">${esc(c.q)}</p>`;
    if (c.shown) b += c.buzz ? `<h2>${esc(c.a)}</h2><p>${mine ? 'Were you right?' : nm(c.buzz) + ' is being marked.'}</p>` : `<h2>${esc(c.a)}</h2>${c.last ? `<p>${c.last.id === me.id ? 'You' : nm(c.last.id)}: ${c.last.ok ? '+' : '−'}${c.last.v}</p>` : ''}`;
    else if (c.w) b += `<h2>${mine ? 'Your answer?' : nm(c.buzz) + ' is answering'}</h2>`;
    else b += `<button id="buzz" class="${mine ? 'won' : ''}"${ready(c) && !out ? '' : ' disabled'}>${mine ? 'You’re first!' : out ? 'Out' : ready(c) ? 'Buzz' : c.buzz ? 'Too late' : 'Wait'}</button><p>${mine ? 'Say your answer out loud.' : out ? 'You’ve had your go on this clue.' : c.buzz ? nm(c.buzz) + ' is answering.' : ready(c) ? 'Tap, or press the space bar.' : 'Listen to the clue. Buzzers open soon.'}</p>`;
  }
  else if (ph === 'finalWager') b = `<h2>Final round</h2><p class="q">${esc(f.cat)}</p>${wform('fwager', e.n)}${e.wagered ? '<p>Wager placed. You can change it until the clue appears.</p>' : ''}`;
  else if (ph === 'finalClue') b = `<p class="q">${esc(f.q)}</p><form data-form="fanswer"><input id="pa" maxlength="200" autocomplete="off" placeholder="Your answer" aria-label="Your answer" value="${esc(e.text)}" required><button class="go">${e.answered ? 'Change answer' : 'Send answer'}</button></form>${e.answered ? `<p>Sent: ${esc(e.text)}</p>` : ''}`;
  else if (ph === 'finalReveal') b = `<h2>${e.done ? (e.ok ? 'Right! +' : 'Not this time, −') + (e.n || 0) : 'Answers are in'}</h2><p>${f.shown ? 'The answer: ' + esc(f.a) : 'Watch the big screen.'}</p>`;
  else { const r = ranked(v), i = r.findIndex(p => p.score === me.score) + 1; b = `<h2>${i === 1 ? 'You won!' : `You finished ${i}${{ 2: 'nd', 3: 'rd' }[i] || (i > 20 ? { 1: 'st', 2: 'nd', 3: 'rd' }[i % 10] || 'th' : 'th')}`}</h2><p>${me.score} points</p>`; }
  return `<div class="pl"><div class="me"><span>${esc(me.name)}</span><b>${pts(me.score)}</b></div><div class="body">${b}</div></div>`;
}

// ---- transitions, on the host page and the big screen ----------------------
const still = matchMedia('(prefers-reduced-motion: reduce)');
const cell = c => app.querySelector(`.tile[data-c="${c.c}"][data-r="${c.r}"]`);
const POP = 'cubic-bezier(.2,1.4,.4,1)', EASE = 'cubic-bezier(.2,.8,.2,1)';
const onto = (a, b) => `translate(${a.left + a.width / 2 - b.left - b.width / 2}px,${a.top + a.height / 2 - b.top - b.height / 2}px) scale(${a.width / b.width},${a.height / b.height})`;
function before(prev, v) { // note where things are, before the screen changes
  if (!prev || role === 'player' || still.matches) return null;
  const o = {};
  if (prev.phase === 'board' && v.clue) o.from = cell(v.clue)?.getBoundingClientRect();
  if (prev.clue && v.phase === 'board') { const e = app.querySelector('.clue'); if (e) { o.box = e.getBoundingClientRect(); o.ghost = e.cloneNode(true); } }
  return o;
}
function after(prev, v, o) {
  const clue = app.querySelector('.clue'), c = v.clue, pc = prev.clue;
  if (v.phase === 'board' && (prev.phase === 'lobby' || prev.round !== v.round)) app.querySelectorAll('.mid .cat,.mid .tile').forEach((e, i) =>
    e.animate([{ transform: 'translateY(-60vh) rotate(-6deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 520, delay: i * 26, easing: POP, fill: 'backwards' }));
  if (o.from && clue) {
    const s = onto(o.from, clue.getBoundingClientRect());
    if (v.phase === 'wager') { clue.animate([{ transform: `perspective(1600px) ${s} rotateY(0)` }, { transform: 'perspective(1600px) rotateY(720deg)' }], { duration: 1300, easing: EASE }); setTimeout(() => burst(70), 850); beep(523, 659, 784, 1047, 1319); }
    else clue.animate([{ transform: `perspective(1600px) ${s} rotateY(-180deg)` }, { transform: 'perspective(1600px) rotateY(0)' }], { duration: 620, easing: EASE });
    if (v.phase === 'clue') [...clue.children].forEach(e => e.className !== 'time' && e.animate([{ opacity: 0 }, { opacity: 0, offset: .45 }, { opacity: 1 }], { duration: 620 }));
  }
  if (prev.phase === 'wager' && v.phase === 'clue') clue?.animate([{ transform: 'perspective(1600px) rotateX(90deg)' }, { transform: 'none' }], { duration: 450, easing: EASE });
  if (o.ghost) { // the clue shrinks back into its place on the board
    const t = cell(pc)?.getBoundingClientRect(), g = o.ghost, b = o.box; if (t) {
      g.classList.add('ghost'); Object.assign(g.style, { left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px' }); g.setAttribute('aria-hidden', 'true'); document.body.append(g);
      g.animate([{ transform: 'none', opacity: 1 }, { transform: onto(t, b), opacity: .2 }], { duration: 480, easing: 'ease-in' }).onfinish = () => g.remove(); setTimeout(() => g.remove(), 700); } }
  if (c && pc) {
    if (c.buzz && !pc.buzz && v.phase === 'clue') app.querySelectorAll('.st mark,.scores .on').forEach(e => e.animate([{ transform: 'scale(.6)' }, { transform: 'scale(1.12)' }, { transform: 'none' }], { duration: 380, easing: 'ease-out' }));
    if (c.last?.ok && !pc.last?.ok) burst(26);
    if (c.shown && !pc.shown) { app.querySelector('.clue .a')?.animate([{ transform: 'perspective(900px) rotateX(-90deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 480, easing: POP }); }
  }
  if (v.phase !== prev.phase && v.phase.startsWith('final')) clue?.animate([{ transform: 'translateY(70vh)' }, { transform: 'none' }], { duration: 650, easing: EASE });
  if (v.phase === 'over' && prev.phase !== 'over') { app.querySelectorAll('.podium div').forEach((e, i) => { e.style.transformOrigin = 'bottom'; e.animate([{ transform: 'scaleY(0)' }, { transform: 'none' }], { duration: 700, delay: [350, 800, 0][i], easing: POP, fill: 'backwards' }); }); setTimeout(() => burst(90), 1200); beep(523, 659, 784, 1047); }
}
function burst(n) {
  const r = app.querySelector('.clue')?.getBoundingClientRect(); if (!r) return;
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  for (let i = 0; i < n; i++) {
    const s = document.createElement('i'), z = 6 + Math.random() * 12, a = Math.random() * 6.283, d = (.25 + Math.random() * .75) * Math.max(r.width, r.height) * .6;
    s.className = 'spark'; s.style.cssText = `left:${x}px;top:${y}px;width:${z}px;height:${z}px;background:${i % 3 ? '#fff' : '#ffd23f'}`; document.body.append(s);
    const dx = Math.cos(a) * d, dy = Math.sin(a) * d * .7;
    s.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${dx}px,${dy}px)`, opacity: 1, offset: .55 }, { transform: `translate(${dx * 1.1}px,${dy + 160}px)`, opacity: 0 }], { duration: 1300 + Math.random() * 700, easing: 'ease-out' }).onfinish = () => s.remove(); setTimeout(() => s.remove(), 2300);
  }
}
// ---- the buzz on a player's phone ------------------------------------------
// Drawn outside #app so a redraw can't cut it short. With reduced motion on, the
// phone still gets a clear flash and glow, but nothing shakes, grows or flies.
const shake = p => { try { return navigator.vibrate?.(p); } catch {} };
function iosTap() { // iPhones have no vibration for web pages; toggling a switch gives a light tap on some versions
  if (navigator.vibrate) return;
  const l = document.createElement('label'), i = document.createElement('input'); l.style.cssText = 'position:fixed;opacity:0;pointer-events:none;left:0;top:0'; l.setAttribute('aria-hidden', 'true');
  i.type = 'checkbox'; i.setAttribute('switch', ''); i.tabIndex = -1; l.append(i); document.body.append(l); l.click(); setTimeout(() => l.remove(), 300);
}
function overlay(css, frames, ms, delay = 0) {
  const d = document.createElement('i'); d.className = 'fxo'; d.setAttribute('aria-hidden', 'true'); d.style.cssText = css; document.body.append(d);
  d.animate(frames, { duration: ms, delay, easing: 'ease-out', fill: 'both' }); setTimeout(() => d.remove(), ms + delay + 50);
}
const flash = (col, top, ms) => overlay(`inset:0;background:${col}`, [{ opacity: top }, { opacity: 0 }], ms);
function ring(b, grow, ms, delay, w = 10, col = '#ffd23f') {
  const r = b.getBoundingClientRect(); overlay(`left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;border-radius:50%;border:${w}px solid ${col};box-shadow:0 0 40px ${col}`, [{ transform: 'none', opacity: 1 }, { transform: `scale(${grow})`, opacity: 0 }], ms, delay);
}
function pressFx(b) { // the instant they press
  shake(70);
  if (still.matches) { flash('#ffd23f', .35, 500); return ring(b, 1, 700, 0, 14); }
  flash('#fff', .55, 260); for (let i = 0; i < 3; i++) ring(b, 2.6, 750, i * 130);
  b.animate([{ transform: 'none' }, { transform: 'translateY(12px) scale(.93)' }, { transform: 'none' }], { duration: 220 });
}
function wonFx() { // the server says they were first
  shake([90, 50, 90, 50, 220]); const b = $('#buzz'); if (!b) return;
  if (still.matches) { flash('#ffd23f', .5, 1100); ring(b, 1, 1400, 0, 18); return; }
  flash('#ffd23f', .6, 700); ring(b, 1.9, 900, 0, 14, '#fff');
  b.animate([0, -9, 9, -8, 8, -5, 5, 0].map((x, i) => ({ transform: `translateX(${x}px) rotate(${x / 2}deg) scale(${i && i < 7 ? 1.08 : 1})` })), { duration: 560 });
}
// ---- falling snow ------------------------------------------------------------
const cv = $('#snow'), cx = cv.getContext('2d'); let flakes = [], raf = 0, tick = 0;
function sizeSnow() {
  const w = innerWidth, h = innerHeight; cv.width = w; cv.height = h;
  flakes = Array.from({ length: Math.round(Math.min(170, w * h / 7000)) }, () => { const r = 1 + Math.random() ** 2 * 4.5; return { x: Math.random() * w, y: Math.random() * h, r, v: 14 + r * 13, p: Math.random() * 6.3 }; }); if (!raf && snowing) flake(0);
}
function flake(dt) {
  cx.clearRect(0, 0, cv.width, cv.height); cx.fillStyle = '#fff';
  for (const f of flakes) { f.p += dt; f.y += f.v * dt; f.x += Math.sin(f.p) * 12 * dt; if (f.y > cv.height + 6) { f.y = -6; f.x = Math.random() * cv.width; }
    cx.globalAlpha = .45 + f.r / 11; cx.beginPath(); cx.arc(f.x, f.y, f.r, 0, 6.3); cx.fill(); }
}
let snowing = false;
const fall = t => { flake(Math.min(.05, (t - tick) / 1000)); tick = t; raf = requestAnimationFrame(fall); };
function setSnow(on) { if (on === snowing) return; snowing = on; cancelAnimationFrame(raf); raf = 0; cx.clearRect(0, 0, cv.width, cv.height); if (on) { if (still.matches) flake(0); else raf = requestAnimationFrame(fall); } }
sizeSnow(); addEventListener('resize', sizeSnow); setSnow(snowOn);

// ---- actions ---------------------------------------------------------------
function startSolo(g) { $('#toast').replaceChildren(); /* never leave a message about the Double on a shared screen */ solo = g; role = 'host'; V = null; show(view(solo, 'host')); scrollTo(0, 0); }
const DO = {
  clue: d => placing ? putDouble(+d.c, +d.r) : clueDialog(+d.c, +d.r),
  place: () => { placing = !placing; editor(); },
  lucky: () => { const o = []; board().rounds[round].cats.forEach((c, i) => c.clues.forEach((k, r) => { if (!k.w && filled(k) && r) o.push([i, r]); })); if (!o.length) return toast('Add some clues below the top row first.'); putDouble(...o[Math.floor(Math.random() * o.length)]); },
  snow: () => { snowOn = !snowOn; store.set('qb-snow', snowOn); if (V) send({ do: 'set', snow: snowOn }); else { setSnow(snowOn); editor(); } }, close: () => dlg.close(), text: textDialog,
  step: d => { const r = board().rounds[round], n = r.cats.length, h = r.cats[0].clues.length; let i = at.c * h + at.r + +d.d; i = (i + n * h) % (n * h); clueDialog(Math.floor(i / h), i % h); },
  clear: () => { const k = board().rounds[round].cats[at.c].clues[at.r]; Object.assign(k, { q: '', a: '', w: false }); keep(); clueDialog(at.c, at.r); },
  round: d => { round = +d.i; editor(); },
  addround: () => { const b = board(), r = b.rounds[0]; b.rounds.push(blankRound(r.cats.length, r.cats[0].clues.length, 200)); round = 1; keep(); editor(); },
  delround: () => risky('Round 2 removed.', () => board().rounds.pop()),
  addcat: () => { const r = board().rounds[round]; r.cats.push({ name: 'Category ' + (r.cats.length + 1), clues: r.cats[0].clues.map(k => ({ v: k.v, q: '', a: '', w: false })) }); keep(); editor(); },
  delcat: d => risky('Category removed.', () => board().rounds[round].cats.splice(+d.i, 1)),
  addrow: () => { board().rounds[round].cats.forEach(c => { const l = c.clues, s = l.length > 1 ? l.at(-1).v - l.at(-2).v : l[0].v; l.push({ v: Math.min(100000, Math.max(1, l.at(-1).v + s)), q: '', a: '', w: false }); }); keep(); editor(); },
  delrow: () => risky('Last row removed.', () => board().rounds[round].cats.forEach(c => c.clues.pop())),
  newb: () => { const b = { id: newId(), ...blankBoard() }; boards.push(b); cur = b.id; round = 0; keep(); editor(); $('#title').focus(); $('#title').select(); },
  dupb: () => { const b = { ...structuredClone(board()), id: newId() }; b.title = clean(b.title + ' copy', 80); boards.push(b); cur = b.id; keep(); editor(); toast('Copy made.'); },
  delb: () => risky('Board deleted.', () => { boards = boards.filter(b => b !== board()); if (!boards.length) boards = [{ id: newId(), ...blankBoard() }]; cur = boards[0].id; }),
  copytext: async () => { const t = $('#tsv'); try { await navigator.clipboard.writeText(t.value); toastIn('Copied.'); } catch { t.select(); toastIn('Press Ctrl+C or ⌘C to copy the selected rows.'); } },
  loadtext: () => { const r = fromText($('#tsv').value, 'Pasted board'); if (r.error) return toastIn(r.error); const b = { id: newId(), ...r.board }; boards.push(b); cur = b.id; round = 0; keep(); dlg.close(); editor(); toast(`${r.used} clues loaded.${r.skipped ? ` ${r.skipped} rows didn’t fit and were skipped.` : ''}`); },
  solo: () => { if (!countFilled(board())) return toast('Add at least one clue first.'); startSolo(newGame(board(), { snow: snowOn })); },
  resume: () => startSolo(store.get('qb-solo')),
  live: async (_, b) => {
    if (!countFilled(board())) return toast('Add at least one clue first.');
    b.disabled = true;
    try { const r = await fetch('/api/rooms', { method: 'POST', body: JSON.stringify({ board: board(), snow: snowOn }) }), j = await r.json(); if (!r.ok) throw Error(j.error);
      store.set('qb-host', { code: j.code, key: j.hostKey }); location.href = '?host=' + j.code; } catch (e) { b.disabled = false; toast(e.message || 'Couldn’t start the game. Check your connection.'); }
  },
  rehost: () => { location.href = '?host=' + store.get('qb-host').code; },
  mute: () => { muted = !muted; store.set('qb-mute', muted); paint(); },
  leave: () => { if (solo) { solo = role = V = null; editor(); } else location.href = './'; },
  player: d => { const p = V.players.find(x => x.id === d.id); if (!p) return; dialog(`<h2>${esc(p.name)}</h2><form class="row" data-form="score" data-id="${p.id}"><label class="fld">Score<input id="sc" type="number" value="${p.score}" required></label><button class="go" style="align-self:end">Save</button></form><div class="row">${V.phase === 'board' ? `<button data-act="control" data-id="${p.id}">Let them choose next</button>` : ''}<button data-act="remove" data-id="${p.id}">Remove from game</button><span class="sp"></span><button data-do="close">Close</button></div>`); },
};
function toastIn(msg) { let p = dlg.querySelector('[role=alert]'); if (!p) { p = document.createElement('p'); p.setAttribute('role', 'alert'); p.style.fontWeight = 800; dlg.firstChild.append(p); } p.textContent = msg; }
document.addEventListener('click', e => {
  const b = e.target.closest('[data-do],[data-act]'); if (!b || b.disabled) return;
  if (b.dataset.do) return DO[b.dataset.do]?.(b.dataset, b);
  const { act: a, id, ok, c, r } = b.dataset, o = { do: a };
  if (id) o.id = id; if (a === 'judge' || a === 'fjudge') o.ok = !!ok; if (c) { o.c = +c; o.r = +r; }
  if (dlg.open) dlg.close(); send(o);
});
const buzz = () => { const b = $('#buzz'); if (b && !b.disabled && !pressed) { pressed = true; setTimeout(() => pressed = false, 1500); send({ do: 'buzz' }); pressFx(b); } };
let tapped = false;
document.addEventListener('pointerdown', e => { const b = e.target.closest?.('#buzz'); tapped = !!b && !b.disabled; if (b) buzz(); });
document.addEventListener('touchend', () => { if (tapped) { tapped = false; try { iosTap(); } catch {} } });
document.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && $('#buzz')) { e.preventDefault(); buzz(); } });
document.addEventListener('submit', e => {
  const f = e.target, k = f.dataset.form; if (!k) return; e.preventDefault(); const i = f.querySelector('input'), v = i.value;
  if (k === 'goto') { const c = v.toUpperCase().trim(); if (!/^[A-Z]{4}$/.test(c)) return toast('Game codes are four letters.'); location.href = '?join=' + c; }
  if (k === 'join') { if (!v.trim()) return; connect(v); }
  if (k === 'add') { i.value = ''; send({ do: 'add', name: v }); $('#addp')?.focus(); }
  if (k === 'wager') send({ do: 'wager', id: f.dataset.id, n: v });
  if (k === 'fw') send({ do: 'fwager', id: f.dataset.id, n: v });
  if (k === 'fwager') send({ do: 'fwager', n: v });
  if (k === 'fanswer') send({ do: 'fanswer', text: v });
  if (k === 'score') { dlg.close(); send({ do: 'score', id: f.dataset.id, n: v }); }
});
document.addEventListener('input', e => {
  const t = e.target, d = t.dataset;
  if (t.id === 'title') board().title = t.value; else if (d.cat) board().rounds[round].cats[+d.cat].name = t.value; else if (d.final) board().final[d.final] = t.value;
  else if (d.k && at) { const k = board().rounds[round].cats[at.c].clues[at.r]; if (d.k === 'w') k.w = t.checked; else if (d.k === 'v') { const n = Math.round(+t.value); if (n > 0 && n <= 100000) k.v = n; } else k[d.k] = t.value; }
  else return; keep();
});
document.addEventListener('change', e => {
  const t = e.target; if (t.id === 'pickb') { cur = t.value; round = 0; keep(); editor(); }
  if (t.id === 'title') { t.defaultValue = t.value; editor(); }
  if (t.dataset.set) send({ do: 'set', [t.dataset.set]: t.value === '' ? null : +t.value });
});

// ---- start -----------------------------------------------------------------
const q = new URLSearchParams(location.search), who = ['join', 'host', 'screen'].find(k => q.get(k));
if (who) {
  code = q.get(who).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); role = who === 'join' ? 'player' : who; online = true;
  if (role !== 'player') { draw(`<h1 class="loading">Connecting…</h1>`); connect(); makeQr(); }
  else if (store.get('qb-me-' + code, null, 'sessionStorage')) { draw(`<h1 class="loading">Rejoining…</h1>`); connect(); } else joinForm();
} else {
  editor();
  fetch('/api/health').then(r => r.json()).then(j => { if (j.app === 'quiz-board') { online = true; if (!role) editor(); } }).catch(() => {});
}
