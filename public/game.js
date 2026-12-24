// The rules of the game. The same file runs on the server (online games)
// and in the browser (one-screen games), so both play identically.

export const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const int = (x, lo, hi, d) => { const n = Math.round(Number(x)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
export const LOCK = 3500; // milliseconds the buzzers stay dark after a clue appears
export const LIMITS = { cats: 6, rows: 6, rounds: 2, players: 40 };

export const blankRound = (cats = 5, rows = 5, step = 100) => ({
  cats: Array.from({ length: cats }, (_, i) => ({
    name: 'Category ' + (i + 1),
    clues: Array.from({ length: rows }, (_, r) => ({ v: step * (r + 1), q: '', a: '', w: false })),
  })),
});
export const blankBoard = title => ({ title: title || 'New board', rounds: [blankRound()], final: { cat: '', q: '', a: '' } });

// Tidies any board, whatever its source, into the one shape the game expects.
export function normBoard(b) {
  const rounds = (Array.isArray(b?.rounds) ? b.rounds : []).slice(0, LIMITS.rounds).map((r, ri) => {
    const cats = (Array.isArray(r?.cats) ? r.cats : []).slice(0, LIMITS.cats);
    const rows = Math.min(LIMITS.rows, Math.max(1, ...cats.map(c => c?.clues?.length || 0)));
    return {
      cats: cats.map(c => ({
        name: clean(c?.name, 60),
        clues: Array.from({ length: rows }, (_, i) => {
          const k = c?.clues?.[i] || {};
          return { v: int(k.v, 1, 100000, 100 * (ri + 1) * (i + 1)), q: clean(k.q, 600), a: clean(k.a, 300), w: !!k.w };
        }),
      })),
    };
  }).filter(r => r.cats.length);
  return {
    title: clean(b?.title, 80) || 'Untitled board',
    rounds: rounds.length ? rounds : [blankRound()],
    final: { cat: clean(b?.final?.cat, 60), q: clean(b?.final?.q, 600), a: clean(b?.final?.a, 300) },
  };
}
export const filled = k => !!(k.q || k.a);
export const countFilled = b => b.rounds.reduce((n, r) => n + r.cats.reduce((m, c) => m + c.clues.filter(filled).length, 0), 0);

// ---- Boards as spreadsheet rows -------------------------------------------
const HEAD = ['Round', 'Category', 'Points', 'Clue', 'Answer', 'Sophia’s Double'];
export function toText(b) {
  const rows = [HEAD];
  b.rounds.forEach((r, i) => r.cats.forEach(c => c.clues.forEach(k => rows.push([i + 1, c.name, k.v, k.q, k.a, k.w ? 'yes' : '']))));
  rows.push(['Final', b.final.cat, '', b.final.q, b.final.a, '']);
  return rows.map(r => r.map(x => clean(x, 600)).join('\t')).join('\n');
}
function cells(text) { // tab-separated, allowing the quoted cells Excel and Sheets produce
  const out = [[]]; let cur = '', q = false, start = true;
  const t = String(text).replace(/\r\n?/g, '\n');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"' && start && /^"(?:[^"]|"")*"(?:\t|\n|$)/.test(t.slice(i, i + 4000))) { q = true; start = false; }
    else if (ch === '\t') { out.at(-1).push(cur); cur = ''; start = true; }
    else if (ch === '\n') { out.at(-1).push(cur); out.push([]); cur = ''; start = true; }
    else { cur += ch; start = false; }
  }
  out.at(-1).push(cur);
  return out;
}
export function fromText(text, title) {
  const rounds = [], final = { cat: '', q: '', a: '' }; let used = 0, skipped = 0;
  for (const row of cells(text)) {
    const [r, cat, v, q, a, w] = row.map(x => clean(x, 600));
    if (!row.some(x => x.trim()) || /^round$/i.test(r)) continue;
    if (/^final/i.test(r)) { Object.assign(final, { cat, q: q || '', a: a || '' }); continue; }
    const n = Number(r);
    if (!(n >= 1 && n <= LIMITS.rounds) || !cat) { skipped++; continue; }
    const rd = rounds[n - 1] ||= new Map();
    if (!rd.has(cat)) { if (rd.size >= LIMITS.cats) { skipped++; continue; } rd.set(cat, []); }
    const list = rd.get(cat);
    if (list.length >= LIMITS.rows) { skipped++; continue; }
    list.push({ v: String(v || '').replace(/[^\d.]/g, '') || 100 * n * (list.length + 1), q, a, w: /^(y|yes|true|x|1|wildcard)$/i.test(w || '') });
    used++;
  }
  if (!used) return { error: 'No clues found. Each row needs a round number, a category, points, a clue and an answer, in separate columns.' };
  const b = { title, rounds: rounds.filter(Boolean).map(m => ({ cats: [...m].map(([name, clues]) => ({ name, clues })) })), final };
  return { board: normBoard(b), used, skipped };
}

// ---- A game in progress ----------------------------------------------------
export function newGame(board, opt = {}) {
  return {
    board: normBoard(board), phase: 'lobby', round: 0, used: {}, clue: null, players: [], control: null, final: null, undo: [], seq: 0,
    set: { lock: LOCK,  timer: int(opt.timer, 0, 60, 10), snow: opt.snow !== false },
  };
}
const P = (s, id) => s.players.find(p => p.id === id);
const clueAt = s => s.board.rounds[s.round].cats[s.clue.c].clues[s.clue.r];
const topValue = s => Math.max(...s.board.rounds[s.round].cats.flatMap(c => c.clues.map(k => k.v)));
export const maxWager = (s, id) => Math.max(P(s, id)?.score || 0, topValue(s));
const hasFinal = s => !!(s.board.final.q || s.board.final.a);

function save(s) { // one undo step
  const { phase, round, used, clue, control, final } = s;
  s.undo.push(JSON.stringify({ phase, round, used, clue, control, final, scores: s.players.map(p => [p.id, p.score]) }));
  if (s.undo.length > 12) s.undo.shift();
}
function openClue(s, extra) {
  Object.assign(s.clue, { asked: true, open: false, buzz: null, tried: [], shown: false, last: null }, extra);
  // lock: a number opens the buzzers after that long; null leaves it to the host
  if (typeof s.set.lock === 'number' && !s.clue.w) { s.clue.open = true; s.clue.openAt = Date.now() + s.set.lock; }
}
const inFinal = s => s.phase.startsWith('final');

export function addPlayer(s, id, name, extra) {
  name = clean(name, 24);
  if (!name) return 'Please enter a name.';
  if (s.players.length >= LIMITS.players) return 'This game is full.';
  if (s.players.some(p => p.name.toLowerCase() === name.toLowerCase())) return 'That name is already taken. Try another.';
  s.players.push({ id, name, score: 0, ...extra });
  if (inFinal(s)) s.final.e[id] = {};
  return null;
}

// Applies one action. `who` is {role:'host'} or {role:'player', id}.
// Returns a message when the action is refused, otherwise null.
export function act(s, who, m) {
  const host = who.role === 'host', c = s.clue, id = String(m.id ?? '');
  // --- things players may do for themselves
  if (!host) {
    if (who.role !== 'player' || !P(s, who.id)) return 'Not allowed.';
    if (m.do === 'buzz') {
      if (s.phase !== 'clue' || !c.open || Date.now() < (c.openAt || 0) || c.buzz || c.tried.includes(who.id)) return null; // too late: not an error
      c.buzz = who.id; c.open = false; s.seq++; return null;
    }
    if (m.do === 'wager' && s.phase === 'wager' && s.control === who.id) return wager(s, who.id, m.n);
    if (m.do === 'fwager' && s.phase === 'finalWager') return finalWager(s, who.id, m.n);
    if (m.do === 'fanswer' && s.phase === 'finalClue') { s.final.e[who.id].text = clean(m.text, 200); return null; }
    return 'You can’t do that right now.';
  }
  // --- host only
  switch (m.do) {
    case 'add': return addPlayer(s, m.newId, m.name, { manual: true });
    case 'remove': {
      if (!P(s, id)) return null;
      s.players = s.players.filter(p => p.id !== id);
      if (s.control === id) s.control = null;
      if (c?.buzz === id) { c.buzz = null; if (c.w) c.shown = true; else c.open = !c.shown; }
      if (s.final) delete s.final.e[id];
      return null;
    }
    case 'score': { const p = P(s, id), n = Number(m.n); if (!p || !Number.isFinite(n)) return 'Enter a number.'; save(s); p.score = int(n, -1e6, 1e6, p.score); return null; }
    case 'control': if (!P(s, id) || !['board', 'wager'].includes(s.phase)) return null; s.control = id; return null;
    case 'set': if ('lock' in m) s.set.lock = m.lock === null ? null : int(m.lock, 0, 10000, LOCK); if ('snow' in m) s.set.snow = !!m.snow; if ('timer' in m) s.set.timer = int(m.timer, 0, 60, 10); return null;
    case 'undo': {
      const u = s.undo.pop(); if (!u) return null;
      const { scores, ...rest } = JSON.parse(u); Object.assign(s, rest);
      for (const [pid, n] of scores) { const p = P(s, pid); if (p) p.score = n; }
      if (s.final) for (const p of s.players) s.final.e[p.id] ||= {};
      return null;
    }
    case 'start': if (s.phase !== 'lobby') return null; if (!s.players.length) return 'Add at least one player first.'; s.phase = 'board'; return null;
    case 'pick': {
      if (s.phase !== 'board') return null;
      const k = s.board.rounds[s.round].cats[m.c]?.clues[m.r], key = `${s.round}.${m.c}.${m.r}`;
      if (!k || !filled(k) || s.used[key]) return null;
      save(s); s.used[key] = 1; s.clue = { c: m.c, r: m.r, w: k.w, wager: null };
      if (k.w) s.phase = 'wager'; else { s.phase = 'clue'; openClue(s); }
      return null;
    }
    case 'wager': return s.phase === 'wager' ? wager(s, id, m.n) : null;
    case 'open': if (s.phase === 'clue' && !c.buzz && !c.shown && !c.w) { c.open = true; c.openAt = 0; } return null;
    case 'close': if (s.phase === 'clue') c.open = false; return null;
    case 'choose': // the host taps a name instead of the player buzzing
      if (s.phase !== 'clue' || c.shown || c.w || !P(s, id) || c.tried.includes(id)) return null;
      c.buzz = id; c.open = false; s.seq++; return null;
    case 'judge': {
      if (s.phase !== 'clue' || !c.buzz) return null;
      const p = P(s, c.buzz), v = c.wager ?? clueAt(s).v;
      save(s);
      c.last = { id: p.id, ok: !!m.ok, v };
      if (m.ok) { p.score += v; s.control = p.id; c.shown = true; c.open = false; c.buzz = null; }
      else {
        p.score -= v; c.tried.push(p.id); c.buzz = null;
        if (c.shown || c.w || s.players.every(x => c.tried.includes(x.id))) { c.shown = true; c.open = false; } else { c.open = true; c.openAt = 0; }
      }
      return null;
    }
    case 'reveal': // if someone has buzzed, they can still be marked right or wrong afterwards
      if (s.phase === 'clue' && !c.shown) { save(s); c.shown = true; c.open = false; } return null;
    case 'back': if (s.phase !== 'clue') return null; save(s); s.phase = 'board'; s.clue = null; return null;
    case 'next':
      if (s.phase !== 'board') return null;
      save(s);
      if (s.board.rounds[s.round + 1]) s.round++;
      else if (hasFinal(s)) { s.phase = 'finalWager'; s.final = { shown: false, e: Object.fromEntries(s.players.map(p => [p.id, {}])) }; }
      else s.phase = 'over';
      return null;
    case 'fwager': return s.phase === 'finalWager' ? finalWager(s, id, m.n) : null;
    case 'fshow': if (s.phase === 'finalWager') { save(s); for (const p of s.players) s.final.e[p.id].n ??= 0; s.phase = 'finalClue'; } return null;
    case 'flock': if (s.phase === 'finalClue') { save(s); s.phase = 'finalReveal'; } return null;
    case 'fjudge': {
      const e = s.final?.e[id]; if (s.phase !== 'finalReveal' || !e || e.done) return null;
      save(s); e.done = true; e.ok = !!m.ok; P(s, id).score += (e.ok ? 1 : -1) * (e.n || 0); return null;
    }
    case 'freveal': if (s.phase === 'finalReveal') { save(s); s.final.shown = true; } return null;
    case 'end': if (s.phase === 'lobby') return null; save(s); s.phase = 'over'; s.clue = null; return null;
    case 'again': Object.assign(s, { phase: 'lobby', round: 0, used: {}, clue: null, control: null, final: null, undo: [] }); s.players.forEach(p => p.score = 0); return null;
  }
  return 'Unknown action.';
}
function amount(s, id, n) {
  const max = maxWager(s, id); n = Number(n);
  return Number.isInteger(n) && n >= 0 && n <= max ? null : `Enter a whole number from 0 to ${max}.`;
}
function wager(s, id, n) {
  if (!P(s, id)) return 'Choose who is playing Sophia’s Double first.';
  const bad = n === '' || n == null ? 'Enter a wager.' : amount(s, id, n); if (bad) return bad;
  s.control = id; s.phase = 'clue'; s.clue.wager = Number(n); openClue(s, { buzz: id }); s.seq++; return null;
}
function finalWager(s, id, n) {
  if (!s.final.e[id]) return null;
  const bad = n === '' || n == null ? 'Enter a wager.' : amount(s, id, n); if (bad) return bad;
  s.final.e[id].n = Number(n); return null;
}

// What one device is allowed to see. Answers (even for the host), unopened clues and wildcard
// positions are left out here, so they never reach a player's device.
export function view(s, role, id, online = {}) {
  const host = role === 'host', rd = s.board.rounds[s.round], c = s.clue, f = s.final, B = s.board;
  const v = {
    title: B.title, phase: s.phase, round: s.round, rounds: B.rounds.length, hasFinal: hasFinal(s), control: s.control, set: s.set, seq: s.seq,
    cats: rd.cats.map((x, ci) => ({ name: x.name, clues: x.clues.map((k, r) => ({ v: k.v, off: !filled(k) || !!s.used[`${s.round}.${ci}.${r}`] })) })),
    players: s.players.map(p => ({ id: p.id, name: p.name, score: p.score, manual: !!p.manual, on: !!p.manual || !!online[p.id] })),
    me: role === 'player' ? id : null,
  };
  if (c) {
    const k = clueAt(s);
    v.clue = { c: c.c, r: c.r, cat: rd.cats[c.c].name, v: k.v, w: !!c.w, wager: c.wager, open: !!c.open, wait: c.open ? Math.max(0, (c.openAt || 0) - Date.now()) : 0, buzz: c.buzz ?? null, tried: c.tried || [], shown: !!c.shown, last: c.last ?? null };
    if (s.phase === 'clue') v.clue.q = k.q;
    if (c.shown) v.clue.a = k.a;
  }
  if (s.phase === 'wager' && s.control) v.max = maxWager(s, s.control);
  if (host) { v.canUndo = s.undo.length > 0; v.maxes = Object.fromEntries(s.players.map(p => [p.id, maxWager(s, p.id)])); }
  if (role === 'player' && P(s, id)) v.myMax = maxWager(s, id);
  if (f) {
    v.final = { cat: B.final.cat, shown: f.shown, e: {} };
    if (s.phase !== 'finalWager') v.final.q = B.final.q;
    if (f.shown) v.final.a = B.final.a;
    for (const p of s.players) {
      const e = f.e[p.id] || {}, all = host || e.done || (role === 'player' && id === p.id);
      v.final.e[p.id] = { wagered: e.n != null, answered: !!e.text, done: !!e.done, ...(all ? { n: e.n ?? null, text: e.text || '', ok: e.ok } : {}) };
    }
  }
  return v;
}

export const starter = () => normBoard({
  title: 'Holiday mixed bag',
  rounds: [{ cats: [
    { name: 'Winter holidays', clues: [
      { v: 100, q: 'This country gives London a Christmas tree for Trafalgar Square each year', a: 'Norway' },
      { v: 200, q: 'Hung in a doorway, this plant is an excuse for a kiss', a: 'Mistletoe' },
      { v: 300, q: 'Scrooge’s late business partner in A Christmas Carol', a: 'Jacob Marley' },
      { v: 400, q: 'The Scottish name for New Year’s Eve', a: 'Hogmanay' },
      { v: 500, q: 'The total number of gifts in The Twelve Days of Christmas, counting every repeat', a: '364' }] },
    { name: 'Inventions', clues: [
      { v: 100, q: 'Alexander Graham Bell patented this in 1876', a: 'The telephone' },
      { v: 200, q: 'Tim Berners-Lee proposed this in 1989 while working at CERN', a: 'The World Wide Web' },
      { v: 300, q: 'Johannes Gutenberg is remembered for this 15th-century machine', a: 'The printing press' },
      { v: 400, q: 'This fastener was inspired by burrs stuck to a dog’s coat', a: 'Velcro', w: true },
      { v: 500, q: 'Her notes on Babbage’s Analytical Engine were published in 1843', a: 'Ada Lovelace' }] },
    { name: 'Capital cities', clues: [
      { v: 100, q: 'Capital of Japan', a: 'Tokyo' }, { v: 200, q: 'Capital of Canada', a: 'Ottawa' },
      { v: 300, q: 'Capital of Australia', a: 'Canberra' }, { v: 400, q: 'Capital of New Zealand', a: 'Wellington' },
      { v: 500, q: 'Capital of Kazakhstan', a: 'Astana' }] },
    { name: 'Under the sea', clues: [
      { v: 100, q: 'The number of arms on an octopus', a: 'Eight' }, { v: 200, q: 'The largest animal known to have lived', a: 'The blue whale' },
      { v: 300, q: 'Males of this upright-swimming fish carry the eggs', a: 'The seahorse' }, { v: 400, q: 'The number of hearts an octopus has', a: 'Three' },
      { v: 500, q: 'The deepest known point in the ocean, in the Mariana Trench', a: 'Challenger Deep' }] },
    { name: 'Five-letter words', clues: [
      { v: 100, q: 'A striped animal that lends its name to a road crossing', a: 'Zebra' }, { v: 200, q: 'It usually has 88 keys', a: 'Piano' },
      { v: 300, q: 'A group of lions', a: 'Pride' }, { v: 400, q: 'A three-line Japanese poem', a: 'Haiku' },
      { v: 500, q: 'The last letter of the Greek alphabet', a: 'Omega' }] },
  ] }],
  final: { cat: 'The solar system', q: 'This planet spins on its side, tilted by about 98 degrees', a: 'Uranus' },
});
