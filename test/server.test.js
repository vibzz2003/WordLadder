import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';

const PORT = 3291;
let proc;
test.before(async () => {
  proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'pipe' });
  await new Promise((res) => proc.stdout.on('data', (d) => String(d).includes('running') && res()));
});
test.after(() => proc.kill());

function client() {
  return new Promise((res) => {
    const ws = new WebSocket(`ws://localhost:${PORT}`);
    const c = { ws, msgs: [], state: null };
    ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      c.msgs.push(m);
      if (m.type === 'state') c.state = m;
    });
    ws.on('open', () => res(c));
  });
}
const send = (c, m) => c.ws.send(JSON.stringify(m));
const until = async (fn, ms = 2000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('timeout');
};

test('room: 4 players max, spectator, race to finish', async () => {
  const host = await client();
  send(host, { type: 'create', name: 'Host' });
  const code = (await until(() => host.state)).code;
  const others = [];
  for (let i = 0; i < 3; i++) {
    const c = await client();
    send(c, { type: 'join', code, name: 'P' + i });
    await until(() => c.state);
    others.push(c);
  }
  const fifth = await client();
  send(fifth, { type: 'join', code, name: 'Late' });
  const err = await until(() => fifth.msgs.find((m) => m.type === 'error'));
  assert.equal(err.code, 'full');
  send(fifth, { type: 'join', code, name: 'Watcher', spectate: true });
  await until(() => fifth.state);

  send(others[0], { type: 'start' });
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(host.state.phase, 'lobby', 'non-host cannot start');
  send(host, { type: 'start' });
  await until(() => host.state.phase === 'playing');
  const { start, target } = host.state.puzzle;

  // an invalid move is rejected
  send(host, { type: 'move', word: 'zzzz' });
  await until(() => host.msgs.find((m) => m.type === 'moveRejected'));

  // opponents' words are hidden; spectators see them
  const hostView = others[0].state.members.find((m) => m.name === 'Host');
  assert.equal(hostView.word, null);
  await until(() => fifth.state.members.find((m) => m.name === 'Host').word === start);

  // play out the shortest path as P0
  const { shortestPath, buildGraph, parseWords } = await import('../shared/ladder.js');
  const fs = await import('node:fs');
  const rd = (f) => parseWords(fs.readFileSync(new URL('../data/' + f, import.meta.url), 'utf8'));
  const path = shortestPath(buildGraph(rd('words.txt'), rd('common.txt')), start, target);
  for (const w of path.slice(1)) send(others[0], { type: 'move', word: w });
  await until(() => host.state.phase === 'roundover');
  assert.equal(host.state.result.reason, 'solved');
  const winner = host.state.members.find((m) => m.id === host.state.result.winnerId);
  assert.equal(winner.name, 'P0');
  assert.equal(winner.score, 1);
  assert.equal(host.state.members.find((m) => m.name === 'P0').steps, path.length - 1);

  for (const c of [host, fifth, ...others]) c.ws.close();
});
