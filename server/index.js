import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  buildGraph,
  parseWords,
  makePuzzle,
  oneLetterApart,
  shortestPath,
  DIFFICULTIES,
} from '../shared/ladder.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readWords = (f) => parseWords(fs.readFileSync(path.join(root, 'data', f), 'utf8'));
const graph = buildGraph(readWords('words.txt'), readWords('common.txt'));

const MAX_PLAYERS = 4;
const MAX_SPECTATORS = 12;
const ROUND_SECONDS = [30, 60, 90];

// ---------- static files ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
};
const STATIC = [
  ['/shared/', path.join(root, 'shared')],
  ['/words.txt', path.join(root, 'data', 'words.txt')],
  ['/common.txt', path.join(root, 'data', 'common.txt')],
  ['/', path.join(root, 'public')],
];

function resolveStatic(urlPath) {
  for (const [prefix, target] of STATIC) {
    if (!urlPath.startsWith(prefix)) continue;
    const isFile = !prefix.endsWith('/');
    if (isFile) return urlPath === prefix ? target : null;
    const rel = urlPath.slice(prefix.length) || 'index.html';
    const full = path.resolve(target, rel);
    if (full !== target && !full.startsWith(target + path.sep)) return null;
    return full;
  }
  return null;
}

const server = http.createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400).end('Bad request');
    return;
  }
  if (urlPath === '/health') return void res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
  if (urlPath === '/api/define') {
    const word = (new URL(req.url, 'http://x').searchParams.get('word') || '').toLowerCase();
    define(word).then((body) => res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' }).end(JSON.stringify(body)));
    return;
  }
  const file = resolveStatic(urlPath);
  if (!file) return void res.writeHead(404).end('Not found');
  fs.readFile(file, (err, data) => {
    if (err) return void res.writeHead(404).end('Not found');
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

// ---------- word meanings ----------
// Looks words up in free online dictionaries (only the word is sent) and caches the results.
// dictionaryapi.dev first, Wiktionary as a fallback for words it lacks. Needs outbound internet.
const defCache = new Map();
const UA = { 'User-Agent': 'WordLadderGame/1.0' };
const stripTags = (h) => String(h).replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

async function fromDictionaryApi(word) {
  const r = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`, { signal: AbortSignal.timeout(5000), headers: UA });
  if (r.status === 404) return { ok: true, entries: [] };
  if (!r.ok) return { ok: false, entries: [] };
  const entries = [];
  for (const e of await r.json()) {
    for (const m of e.meanings || []) {
      const d = m.definitions?.[0];
      if (d?.definition && entries.length < 4 && !entries.some((x) => x.pos === m.partOfSpeech)) {
        entries.push({ pos: m.partOfSpeech.toLowerCase(), def: d.definition, example: d.example || null });
      }
    }
  }
  return { ok: true, entries };
}

async function fromWiktionary(word) {
  const r = await fetch(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`, { signal: AbortSignal.timeout(5000), headers: UA });
  if (r.status === 404) return { ok: true, entries: [] };
  if (!r.ok) return { ok: false, entries: [] };
  const data = await r.json();
  const entries = [];
  for (const m of data.en || []) {
    const d = m.definitions?.find((x) => stripTags(x.definition));
    if (d && entries.length < 4 && !entries.some((x) => x.pos === m.partOfSpeech.toLowerCase())) {
      entries.push({ pos: m.partOfSpeech.toLowerCase(), def: stripTags(d.definition), example: d.examples?.[0] ? stripTags(d.examples[0]) : null });
    }
  }
  return { ok: true, entries };
}

async function define(word) {
  const empty = { word, entries: [] };
  if (!graph.set.has(word)) return empty;
  if (defCache.has(word)) return defCache.get(word);
  let reliable = true;
  for (const lookup of [fromDictionaryApi, fromWiktionary]) {
    try {
      const res = await lookup(word);
      if (res.entries.length) {
        const out = { word, entries: res.entries };
        defCache.set(word, out);
        return out;
      }
      reliable = reliable && res.ok;
    } catch {
      reliable = false;
    }
  }
  if (reliable) defCache.set(word, empty);
  return empty;
}

// ---------- rooms ----------
const rooms = new Map();
let nextId = 1;

const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);

function makeCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += letters[Math.floor(Math.random() * letters.length)];
    if (!rooms.has(c)) return c;
  }
}

const send = (ws, msg) => {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
};
const players = (room) => [...room.members.values()].filter((m) => m.role === 'player');

function snapshot(room, viewer) {
  const spectatorView = viewer.role === 'spectator';
  return {
    type: 'state',
    code: room.code,
    you: viewer.id,
    hostId: room.hostId,
    phase: room.phase,
    settings: room.settings,
    round: room.round,
    remainingMs: room.phase === 'playing' ? Math.max(0, room.endsAt - Date.now()) : 0,
    puzzle: room.puzzle && room.phase !== 'lobby' ? { start: room.puzzle.start, target: room.puzzle.target, steps: room.puzzle.steps } : null,
    result: room.result,
    members: [...room.members.values()].map((m) => ({
      id: m.id,
      name: m.name,
      role: m.role,
      score: m.score,
      inRound: m.inRound,
      steps: m.path.length ? m.steps : 0,
      finished: m.finished,
      // Opponents' words stay hidden from players; spectators watch everything.
      word: spectatorView || m.id === viewer.id ? m.path[m.path.length - 1] || null : null,
      path: m.id === viewer.id ? m.path : undefined,
    })),
  };
}

function broadcast(room) {
  for (const m of room.members.values()) send(m.ws, snapshot(room, m));
}
const toRoom = (room, msg) => {
  for (const m of room.members.values()) send(m.ws, msg);
};

function startRound(room) {
  const rand = Math.random;
  room.puzzle = makePuzzle(graph, room.settings.difficulty, rand);
  room.phase = 'playing';
  room.round += 1;
  room.result = null;
  room.endsAt = Date.now() + room.settings.seconds * 1000;
  for (const m of room.members.values()) {
    m.inRound = m.role === 'player';
    m.path = m.inRound ? [room.puzzle.start] : [];
    m.steps = 0;
    m.finished = false;
  }
  clearTimeout(room.timer);
  room.timer = setTimeout(() => endRound(room, null), room.settings.seconds * 1000 + 50);
  broadcast(room);
}

function endRound(room, winner) {
  if (room.phase !== 'playing') return;
  clearTimeout(room.timer);
  if (winner) winner.score += 1;
  room.phase = room.round >= room.settings.rounds ? 'final' : 'roundover';
  room.result = {
    winnerId: winner ? winner.id : null,
    reason: winner ? 'solved' : 'timeout',
    solution: shortestPath(graph, room.puzzle.start, room.puzzle.target),
  };
  broadcast(room);
}

function removeMember(room, member) {
  room.members.delete(member.id);
  if (room.members.size === 0) {
    clearTimeout(room.timer);
    rooms.delete(room.code);
    return;
  }
  if (room.hostId === member.id) {
    const next = players(room)[0] || [...room.members.values()][0];
    room.hostId = next.id;
  }
  if (room.phase === 'playing' && players(room).filter((p) => p.inRound).length === 0) {
    clearTimeout(room.timer);
    room.phase = 'lobby';
    room.round = 0;
  }
  if (players(room).length < 2 && room.phase !== 'lobby' && room.phase !== 'playing') {
    room.phase = 'lobby';
    room.round = 0;
    for (const m of room.members.values()) m.score = 0;
  }
  broadcast(room);
}

function sanitizeSettings(input, current) {
  const s = { ...current };
  if (input && typeof input === 'object') {
    if (DIFFICULTIES[input.difficulty]) s.difficulty = input.difficulty;
    const rounds = Number(input.rounds);
    if (Number.isInteger(rounds) && rounds >= 1 && rounds <= 7) s.rounds = rounds;
    const seconds = Number(input.seconds);
    if (ROUND_SECONDS.includes(seconds)) s.seconds = seconds;
  }
  return s;
}

function handle(ws, ctx, msg) {
  const room = ctx.room;
  const me = ctx.member;

  if (msg.type === 'create' || msg.type === 'join') {
    if (room) return send(ws, { type: 'error', message: 'You are already in a room.' });
    const name = clean(msg.name, 16) || 'Player';
    let target;
    let role = 'player';
    if (msg.type === 'create') {
      target = { code: makeCode(), members: new Map(), hostId: null, phase: 'lobby', round: 0, puzzle: null, result: null, timer: null, endsAt: 0, settings: { difficulty: 'medium', rounds: 3, seconds: 60 } };
      rooms.set(target.code, target);
    } else {
      target = rooms.get(clean(msg.code, 4).toUpperCase());
      if (!target) return send(ws, { type: 'error', message: 'No room with that code.' });
      const spectators = [...target.members.values()].filter((m) => m.role === 'spectator').length;
      if (msg.spectate) {
        role = 'spectator';
        if (spectators >= MAX_SPECTATORS) return send(ws, { type: 'error', message: 'Too many spectators in that room.' });
      } else if (players(target).length >= MAX_PLAYERS) {
        return send(ws, { type: 'error', code: 'full', message: 'Room is full (4 players). You can join as a spectator.' });
      }
    }
    const member = { id: nextId++, name, ws, role, score: 0, inRound: false, path: [], steps: 0, finished: false, lastChat: 0 };
    target.members.set(member.id, member);
    if (!target.hostId) target.hostId = member.id;
    ctx.room = target;
    ctx.member = member;
    broadcast(target);
    toRoom(target, { type: 'chat', system: true, text: `${name} ${role === 'spectator' ? 'is spectating' : 'joined'}.`, t: Date.now() });
    return;
  }

  if (!room || !me) return send(ws, { type: 'error', message: 'Join a room first.' });

  switch (msg.type) {
    case 'settings':
      if (me.id !== room.hostId || room.phase !== 'lobby') return;
      room.settings = sanitizeSettings(msg.settings, room.settings);
      broadcast(room);
      break;
    case 'start':
      if (me.id !== room.hostId) return;
      if (room.phase === 'lobby' || room.phase === 'final') {
        if (players(room).length < 2) return send(ws, { type: 'error', message: 'Need at least 2 players to start.' });
        if (room.phase === 'final') for (const m of room.members.values()) m.score = 0;
        room.round = 0;
        startRound(room);
      } else if (room.phase === 'roundover') {
        if (players(room).length < 2) return send(ws, { type: 'error', message: 'Need at least 2 players to continue.' });
        startRound(room);
      }
      break;
    case 'lobby':
      if (me.id !== room.hostId || (room.phase !== 'final' && room.phase !== 'roundover')) return;
      room.phase = 'lobby';
      room.round = 0;
      room.result = null;
      for (const m of room.members.values()) {
        m.score = 0;
        m.path = [];
        m.inRound = false;
      }
      broadcast(room);
      break;
    case 'move': {
      if (room.phase !== 'playing' || !me.inRound || me.finished) return;
      const word = String(msg.word ?? '').toLowerCase();
      const current = me.path[me.path.length - 1];
      let reason = null;
      if (!/^[a-z]{4}$/.test(word) || !graph.set.has(word)) reason = `"${word.toUpperCase()}" is not in the dictionary.`;
      else if (!oneLetterApart(current, word)) reason = 'Change exactly one letter.';
      else if (me.path.includes(word)) reason = 'You already used that word.';
      if (reason) return send(ws, { type: 'moveRejected', reason });
      me.path.push(word);
      me.steps += 1;
      if (word === room.puzzle.target) {
        me.finished = true;
        endRound(room, me);
      } else broadcast(room);
      break;
    }
    case 'undo':
      if (room.phase !== 'playing' || !me.inRound || me.finished || me.path.length < 2) return;
      me.path.pop();
      broadcast(room);
      break;
    case 'chat': {
      const text = clean(msg.text, 200);
      const now = Date.now();
      if (!text || now - me.lastChat < 400) return;
      me.lastChat = now;
      toRoom(room, { type: 'chat', from: me.name, role: me.role, text, t: now });
      break;
    }
    default:
      break;
  }
}

const wss = new WebSocketServer({ server, maxPayload: 4096 });
wss.on('connection', (ws) => {
  const ctx = { room: null, member: null };
  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (msg && typeof msg === 'object') handle(ws, ctx, msg);
  });
  ws.on('close', () => {
    if (ctx.room && ctx.member) {
      toRoom(ctx.room, { type: 'chat', system: true, text: `${ctx.member.name} left.`, t: Date.now() });
      removeMember(ctx.room, ctx.member);
    }
  });
  ws.on('error', () => {});
});

const port = Number(process.env.PORT) || 3200;
server.listen(port, () => console.log(`Word Ladder running on http://localhost:${port}`));

export { server, graph };
