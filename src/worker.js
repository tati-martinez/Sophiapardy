// Quiz board server: one small "room" per game code.
import { DurableObject } from 'cloudflare:workers';
import { newGame, act, addPlayer, view, normBoard, countFilled } from '../public/game.js';

const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'; // no vowels, so no accidental words
const KEEP = 12 * 3600e3;               // rooms are deleted 12 hours after the last action
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const code4 = () => [...crypto.getRandomValues(new Uint32Array(4))].map(n => LETTERS[n % LETTERS.length]).join('');

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/api/health') return json({ ok: true, app: 'quiz-board', v: 1 });
    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      const text = await req.text();
      if (text.length > 200000) return json({ error: 'That board is too large.' }, 413);
      let body; try { body = JSON.parse(text); } catch { return json({ error: 'Bad request.' }, 400); }
      const board = normBoard(body.board);
      if (!countFilled(board)) return json({ error: 'Add at least one clue first.' }, 400);
      for (let i = 0; i < 8; i++) {
        const code = code4(), hostKey = crypto.randomUUID();
        if (await env.ROOMS.get(env.ROOMS.idFromName(code)).create(board, hostKey, { snow: body.snow })) return json({ code, hostKey });
      }
      return json({ error: 'Couldn’t find a free code. Please try again.' }, 503);
    }
    const m = url.pathname.match(/^\/api\/rooms\/([A-Z]{4})\/ws$/);
    if (m && req.headers.get('upgrade') === 'websocket') {
      const origin = req.headers.get('origin');
      if (origin && new URL(origin).host !== url.host) return json({ error: 'Not allowed.' }, 403);
      return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(req);
    }
    if (url.pathname.startsWith('/api/')) return json({ error: 'Not found.' }, 404);
    return env.ASSETS.fetch(req);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => { this.r = (await ctx.storage.get('room')) || null; });
  }
  async create(board, hostKey, opt) {
    if (this.r) return false;
    this.r = { hostKey, s: newGame(board, opt) };
    await this.save();
    return true;
  }
  async save() { await this.ctx.storage.put('room', this.r); await this.ctx.storage.setAlarm(Date.now() + KEEP); }
  async alarm() {
    for (const ws of this.ctx.getWebSockets()) { this.send(ws, { t: 'gone' }); try { ws.close(1000); } catch {} }
    this.r = null; await this.ctx.storage.deleteAll();
  }
  async fetch() {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    if (!this.r) { this.send(server, { t: 'gone' }); server.close(1000); }
    return new Response(null, { status: 101, webSocket: client });
  }
  send(ws, o) { try { ws.send(JSON.stringify(o)); } catch {} }
  tag(ws) { return ws.deserializeAttachment() || {}; }
  live(skip) { return this.ctx.getWebSockets().filter(w => w !== skip && w.readyState === 1 && this.tag(w).role); }
  tell(skip) {
    const all = this.live(skip), on = {};
    for (const w of all) { const t = this.tag(w); if (t.role === 'player') on[t.id] = true; }
    for (const w of all) { const t = this.tag(w); this.send(w, { t: 'view', v: view(this.r.s, t.role, t.id, on) }); }
  }
  async webSocketMessage(ws, raw) {
    if (!this.r || typeof raw !== 'string' || raw.length > 4000) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    const s = this.r.s, tag = this.tag(ws), no = msg => this.send(ws, { t: 'error', msg });
    if (m.t === 'hello') {
      if (tag.role) return;
      if (m.role === 'host') {
        if (m.key !== this.r.hostKey) return this.send(ws, { t: 'denied', msg: 'This device isn’t the host of that game.' });
        ws.serializeAttachment({ role: 'host' });
      } else if (m.role === 'screen') ws.serializeAttachment({ role: 'screen' });
      else if (m.role === 'player') {
        let p = m.key && s.players.find(x => x.key === m.key);
        if (!p) {
          const name = String(m.name ?? '').trim();
          if (!name) return this.send(ws, { t: 'denied', msg: '' });
          // Same name, and that device has gone: let them back in with their score.
          p = s.players.find(x => !x.manual && x.name.toLowerCase() === name.toLowerCase());
          if (p && this.live().some(w => this.tag(w).id === p.id)) p = null;
          if (p) p.key = crypto.randomUUID();
          else {
            const id = crypto.randomUUID().slice(0, 8), bad = addPlayer(s, id, name, { key: crypto.randomUUID() });
            if (bad) return this.send(ws, { t: 'denied', msg: bad });
            p = s.players.at(-1);
          }
        }
        ws.serializeAttachment({ role: 'player', id: p.id });
        this.send(ws, { t: 'you', key: p.key, name: p.name });
      } else return;
      await this.save(); return this.tell();
    }
    if (m.t !== 'act' || !tag.role) return;
    if (m.do === 'add') m.newId = crypto.randomUUID().slice(0, 8);
    const bad = act(s, tag, m);
    if (bad) return no(bad);
    if (m.do === 'remove') for (const w of this.live()) if (this.tag(w).id === m.id) { this.send(w, { t: 'gone', msg: 'The host removed you from the game.' }); w.serializeAttachment({}); w.close(1000); }
    this.tell();             // tell everyone first, so buzzers feel instant
    await this.save();
  }
  async webSocketClose(ws) { try { ws.close(); } catch {} if (this.r) this.tell(ws); }
  async webSocketError(ws) { if (this.r) this.tell(ws); }
}
