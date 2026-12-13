import {
  buildGraph,
  parseWords,
  makePuzzle,
  shortestPath,
  oneLetterApart,
  matchingLetters,
  hashString,
  mulberry32,
  DIFFICULTIES,
  MAX_STEPS,
  TIMED_SECONDS,
} from '/shared/ladder.js';
import { sfx, toggleMute, isMuted } from '/sound.js';

const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const MODES = {
  timed: { label: 'Timed', desc: `Beat the ${TIMED_SECONDS}-second clock` },
  free: { label: 'Free', desc: 'No limits, take your time' },
  stepper: { label: 'Stepper', desc: `At most ${MAX_STEPS} steps` },
};
const MAX_HINTS = 3;

const S = {
  graph: null,
  name: localStorage.getItem('wl-name') || '',
  setup: { mode: 'free', difficulty: 'medium', daily: false },
  screen: 'loading',
  ws: null,
  room: null,
  chat: [],
  g: null,
  timer: null,
};

// ---------- chat (one persistent element, moved between screens) ----------
const chatEl = document.createElement('div');
chatEl.className = 'chat';
chatEl.innerHTML = `<div class="log" id="chatlog" aria-live="polite"></div>
  <form id="chatform"><input maxlength="200" placeholder="Say something…" autocomplete="off" aria-label="Chat message"><button class="btn">Send</button></form>`;
chatEl.querySelector('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = chatEl.querySelector('input');
  const text = input.value.trim();
  if (text) wsSend({ type: 'chat', text });
  input.value = '';
});
function renderChat() {
  const log = $('#chatlog', chatEl);
  log.replaceChildren(
    ...S.chat.slice(-60).map((m) => {
      const d = document.createElement('div');
      if (m.system) {
        d.className = 'sys';
        d.textContent = m.text;
      } else {
        const b = document.createElement('b');
        b.textContent = m.from + (m.role === 'spectator' ? ' 👀' : '') + ': ';
        d.append(b, document.createTextNode(m.text));
      }
      return d;
    }),
  );
  log.scrollTop = log.scrollHeight;
}
const mountChat = () => {
  const slot = $('#chatSlot');
  if (slot) slot.appendChild(chatEl);
  renderChat();
};

// ---------- helpers ----------
let toastTimer;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}
const fmtTime = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const fmtElapsed = (ms) => fmtTime(Math.floor(ms / 1000) * 1000);
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const tilesHtml = (word, cls = '') => [...word].map((c) => `<span class="t ${cls}">${esc(c)}</span>`).join('');
const me = () => S.room && S.room.members.find((m) => m.id === S.room.you);
const isHost = () => S.room && S.room.hostId === S.room.you;

// ---------- websocket ----------
function wsSend(msg) {
  if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(msg));
}
function connect() {
  if (S.ws && S.ws.readyState === 1) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
    S.ws = ws;
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('Could not reach the game server.'));
    ws.onmessage = (ev) => onServer(JSON.parse(ev.data));
    ws.onclose = () => {
      if (S.ws === ws && S.room) {
        toast('Disconnected from the room.');
        resetMulti();
        renderHome();
      }
    };
  });
}
function resetMulti() {
  if (S.ws) {
    const ws = S.ws;
    S.ws = null;
    ws.onclose = null;
    ws.close();
  }
  S.room = null;
  S.chat = [];
  S.g = null;
  stopTimer();
}

function onServer(msg) {
  switch (msg.type) {
    case 'error':
      toast(msg.message);
      if (msg.code === 'full') {
        const box = $('#spectate');
        if (box) box.checked = true;
      }
      break;
    case 'state':
      onState(msg);
      break;
    case 'moveRejected':
      sfx('error');
      setMsg(msg.reason, 'bad');
      shakeCurrent();
      break;
    case 'chat':
      S.chat.push(msg);
      renderChat();
      break;
  }
}

// ---------- home ----------
function renderHome() {
  stopTimer();
  S.screen = 'home';
  S.g = null;
  const daily = JSON.parse(localStorage.getItem('wl-daily-' + todayKey()) || 'null');
  app.innerHTML = `
    <section class="hero">
      <h1>Change one letter.<br>Reach the target word.</h1>
      <div class="mini-ladder">${tilesHtml('cold', 'start')}</div><div class="muted">cold → cord → card → ward → warm</div>
      <p class="muted">Turn the first word into the second, one letter at a time, using real words only. Play solo or race up to 3 friends.</p>
    </section>
    <div class="grid2">
      <div class="card stack">
        <h2>Play solo</h2>
        <p class="muted">Timed, Free or Stepper mode, with hints, three difficulty levels and a daily puzzle.</p>
        ${daily ? `<div class="pill">Today's puzzle solved in ${daily.steps} steps ✔</div>` : ''}
        <button class="btn primary big" data-act="solo">Start solo game</button>
      </div>
      <div class="card stack">
        <h2>Multiplayer</h2>
        <label class="field">Your name<input id="name" maxlength="16" placeholder="Enter a name" value="${esc(S.name)}"></label>
        <button class="btn primary" data-act="create">Create a room</button>
        <div class="row">
          <input id="code" class="grow" maxlength="4" placeholder="ROOM CODE" autocapitalize="characters" style="text-transform:uppercase;letter-spacing:.2em">
          <button class="btn" data-act="join">Join</button>
        </div>
        <label class="row muted"><input id="spectate" type="checkbox" style="width:auto"> Join as spectator</label>
      </div>
    </div>`;
  $('#name').addEventListener('input', (e) => {
    S.name = e.target.value;
    localStorage.setItem('wl-name', S.name);
  });
}

function getName() {
  const n = (S.name || '').trim();
  if (!n) {
    toast('Enter a name first.');
    $('#name')?.focus();
    return null;
  }
  return n;
}

async function enterRoom(msg) {
  try {
    await connect();
    wsSend(msg);
  } catch (e) {
    toast(e.message);
  }
}

// ---------- solo setup ----------
function renderSetup() {
  S.screen = 'setup';
  const st = S.setup;
  const daily = JSON.parse(localStorage.getItem('wl-daily-' + todayKey()) || 'null');
  const choice = (act, key, val, label, desc) =>
    `<button class="choice ${st[key] === val ? 'on' : ''}" data-act="${act}" data-v="${val}"><b>${label}</b><small>${desc}</small></button>`;
  app.innerHTML = `
    <div class="card stack">
      <h2>Solo game</h2>
      <div><h3>Mode</h3><div class="choices">${Object.entries(MODES).map(([k, m]) => choice('set-mode', 'mode', k, m.label, m.desc)).join('')}</div></div>
      <div><h3>Difficulty</h3><div class="choices">${Object.entries(DIFFICULTIES)
        .map(([k, d]) => choice('set-diff', 'difficulty', k, d.label, `${d.min}–${d.max} steps apart`))
        .join('')}</div>
        ${st.daily ? '<p class="muted">The daily puzzle is always Medium.</p>' : ''}</div>
      <label class="row"><input type="checkbox" id="daily" style="width:auto" ${st.daily ? 'checked' : ''}> <span><b>Daily puzzle</b> — the same puzzle for everyone today${daily ? ` (solved in ${daily.steps} steps)` : ''}</span></label>
      <div class="row"><button class="btn primary big" data-act="start-solo">Start</button><button class="btn" data-act="home">Back</button></div>
    </div>`;
  $('#daily').addEventListener('change', (e) => {
    S.setup.daily = e.target.checked;
    renderSetup();
  });
}

// ---------- lobby ----------
function renderLobby() {
  S.screen = 'lobby';
  stopTimer();
  app.innerHTML = `
    <div class="layout multi">
      <div class="stack">
        <div class="card"><div class="muted" style="text-align:center">Room code — share it with friends</div>
          <div class="code" id="roomCode"></div>
          <div class="row" style="justify-content:center"><button class="btn" data-act="copy-code">Copy code</button><button class="btn" data-act="leave">Leave room</button></div></div>
        <div class="card stack" id="lobbySettings"></div>
      </div>
      <div class="stack">
        <div class="card"><h3>Players</h3><div class="plist" id="plist"></div></div>
        <div class="card"><h3>Chat</h3><div id="chatSlot"></div></div>
      </div>
    </div>`;
  mountChat();
  updateLobby();
}
function updateLobby() {
  const r = S.room;
  $('#roomCode').textContent = r.code;
  $('#plist').innerHTML = playerListHtml(r, false);
  const s = r.settings;
  const players = r.members.filter((m) => m.role === 'player').length;
  const host = isHost();
  const sel = (id, opts, val) =>
    `<select id="${id}" ${host ? '' : 'disabled'}>${opts.map(([v, l]) => `<option value="${v}" ${String(v) === String(val) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  $('#lobbySettings').innerHTML = `
    <h2>Race settings</h2>
    <p class="muted">Multiplayer is always <b>Timed</b>: first to reach the target wins the round. ${host ? '' : 'The host controls the settings.'}</p>
    <div class="grid2">
      <label class="field">Difficulty${sel('s-diff', Object.entries(DIFFICULTIES).map(([k, d]) => [k, `${d.label} (${d.min}–${d.max} steps)`]), s.difficulty)}</label>
      <label class="field">Rounds${sel('s-rounds', [1, 2, 3, 4, 5, 7].map((n) => [n, `${n} round${n > 1 ? 's' : ''}`]), s.rounds)}</label>
      <label class="field">Time per round${sel('s-secs', [30, 60, 90].map((n) => [n, `${n} seconds`]), s.seconds)}</label>
    </div>
    ${host
      ? `<button class="btn primary big" data-act="start-room" ${players < 2 ? 'disabled' : ''}>${players < 2 ? 'Waiting for another player…' : 'Start game'}</button>`
      : '<p class="muted">Waiting for the host to start…</p>'}`;
  if (host) {
    const send = () => wsSend({ type: 'settings', settings: { difficulty: $('#s-diff').value, rounds: Number($('#s-rounds').value), seconds: Number($('#s-secs').value) } });
    for (const id of ['#s-diff', '#s-rounds', '#s-secs']) $(id).addEventListener('change', send);
  }
}
function playerListHtml(r, showWords) {
  const players = r.members.filter((m) => m.role === 'player');
  const specs = r.members.filter((m) => m.role === 'spectator');
  const row = (m) => `<div class="pl ${m.id === r.you ? 'me' : ''}">
      <span class="nm">${esc(m.name)}${m.id === r.hostId ? '<span class="badge host">host</span>' : ''}${m.id === r.you ? '<span class="badge">you</span>' : ''}</span>
      <span>🏆 ${m.score}</span>
      ${showWords ? `<span class="sub"><span>${m.inRound ? (m.finished ? '✔ finished' : `Steps: <b>${m.steps}</b>`) : 'Joins next round'}</span><span>${m.word ? esc(m.word.toUpperCase()) : ''}</span></span>` : ''}
    </div>`;
  return (
    players.map(row).join('') +
    (specs.length ? `<div class="muted" style="font-size:13px">👀 Spectating: ${specs.map((s) => esc(s.name)).join(', ')}</div>` : '')
  );
}

// ---------- game ----------
const KEYROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

function mountGame() {
  S.screen = 'game';
  const multi = S.g.kind === 'multi';
  app.innerHTML = `
    <div class="layout multi">
      <div class="stack">
        <div class="card stack">
          <div class="hud"><div class="row" id="hudL"></div><div class="row" id="hudR"></div></div>
          <div class="goal"><div class="tiles" id="goalStart"></div><span class="arrow">➜</span><div class="tiles" id="goalTarget"></div></div>
          <div class="ladder" id="ladder"></div>
          <div id="play" class="stack">
            <div class="current" id="current"></div>
            <div class="msg" id="msg"></div>
            <div class="keyboard" id="kb">${KEYROWS.map((r) => `<div class="krow">${[...r].map((k) => `<button class="key" data-act="key" data-k="${k}">${k}</button>`).join('')}</div>`).join('')}</div>
            <div class="actions"><button class="btn" data-act="undo">↶ Undo</button><button class="btn" data-act="hint" id="hintBtn"></button>
              <button class="btn" data-act="${multi ? 'leave' : 'home'}">${multi ? 'Leave room' : 'Quit'}</button></div>
          </div>
          <div id="watching" class="msg" hidden>👀 You're spectating. Watch the race below!</div>
        </div>
      </div>
      <div class="stack">
        <div class="card meaning" id="meaning" aria-live="polite"></div>
        ${multi ? `<div class="card"><h3>Players</h3><div class="plist" id="plist"></div></div><div class="card"><h3>Chat</h3><div id="chatSlot"></div></div>` : ''}
      </div>
    </div>
    <div id="overlayRoot"></div>`;
  showMeaning(S.g.defWord);
  if (multi) mountChat();
}

function stopTimer() {
  clearInterval(S.timer);
  S.timer = null;
}
function startTimer() {
  if (S.timer) return;
  S.timer = setInterval(tick, 250);
}
function tick() {
  const g = S.g;
  if (!g || S.screen !== 'game') return;
  updateClock();
  if (g.kind === 'solo' && g.mode === 'timed' && g.status === 'playing' && Date.now() >= g.endsAt) finishSolo(false, 'Time is up!');
}
function elapsed() {
  return (S.g.endedAt || Date.now()) - S.g.startedAt;
}
function updateClock() {
  const g = S.g;
  const el = $('#clock');
  if (!el) return;
  if (g.mode === 'timed') {
    const left = g.status === 'playing' ? g.endsAt - Date.now() : 0;
    el.textContent = '⏱ ' + fmtTime(left);
    el.classList.toggle('warn', g.status === 'playing' && left <= 10000);
  } else {
    el.textContent = '⏱ ' + fmtElapsed(elapsed());
  }
}

function newGameModel(base) {
  return { sel: null, hint: null, hintsLeft: MAX_HINTS, msg: '', msgCls: '', status: 'playing', flip: [], over: null, startedAt: Date.now(), endedAt: 0, sounded: false, ...base };
}

function startSolo(opts = S.setup, puzzleOverride = null) {
  const daily = opts.daily;
  const difficulty = daily ? 'medium' : opts.difficulty;
  const puzzle = puzzleOverride || (daily ? makePuzzle(S.graph, 'medium', mulberry32(hashString('wordladder-' + todayKey()))) : makePuzzle(S.graph, difficulty));
  S.g = newGameModel({
    kind: 'solo',
    mode: opts.mode,
    difficulty,
    daily,
    puzzle,
    path: [puzzle.start],
    steps: 0,
    maxSteps: opts.mode === 'stepper' ? MAX_STEPS : null,
    endsAt: Date.now() + TIMED_SECONDS * 1000,
  });
  mountGame();
  updateGame();
  startTimer();
}

function finishSolo(won, reason) {
  const g = S.g;
  if (g.status !== 'playing') return;
  g.status = won ? 'won' : 'lost';
  g.endedAt = Date.now();
  if (won && g.daily) {
    const key = 'wl-daily-' + todayKey();
    const prev = JSON.parse(localStorage.getItem(key) || 'null');
    if (!prev || g.steps < prev.steps) localStorage.setItem(key, JSON.stringify({ steps: g.steps, mode: g.mode }));
  }
  const par = g.puzzle.steps;
  g.over = {
    title: won ? (g.steps <= par ? 'Perfect ladder! 🌟' : 'Solved! 🎉') : reason || 'Out of luck',
    detail: won ? `${g.steps} step${g.steps === 1 ? '' : 's'} in ${fmtElapsed(g.endedAt - g.startedAt)}` : `You used ${g.steps} step${g.steps === 1 ? '' : 's'}.`,
    sections: [
      ...(won ? [{ label: `Your ladder (${g.steps} steps)`, path: g.path }] : []),
      won && g.steps <= par
        ? null
        : { label: `It could have been done in ${par} steps:`, path: shortestPath(S.graph, g.puzzle.start, g.puzzle.target), best: true },
    ].filter(Boolean),
    buttons: `<button class="btn primary" data-act="again">${g.daily ? 'Retry' : 'Play again'}</button><button class="btn" data-act="solo">Change mode</button><button class="btn" data-act="home">Home</button>`,
  };
  updateGame();
}

const cur = () => S.g.path[S.g.path.length - 1];

function setMsg(text, cls = '') {
  if (!S.g) return;
  S.g.msg = text;
  S.g.msgCls = cls;
  const m = $('#msg');
  if (m) {
    m.textContent = text;
    m.className = 'msg ' + cls;
  }
}
function shakeCurrent() {
  const c = $('#current');
  if (!c) return;
  c.classList.remove('shake');
  void c.offsetWidth;
  c.classList.add('shake');
}

function pressLetter(letter) {
  const g = S.g;
  if (!g || g.status !== 'playing' || g.watching) return;
  if (g.sel === null) {
    setMsg('Tap a letter tile first, then pick its new letter.', '');
    return;
  }
  const word = cur();
  if (word[g.sel] === letter) {
    setMsg('Pick a different letter.', 'bad');
    return;
  }
  sfx('key');
  submitMove(word.slice(0, g.sel) + letter + word.slice(g.sel + 1), g.sel);
}

function submitMove(word, pos) {
  const g = S.g;
  if (g.kind === 'multi') {
    g.pendingFlip = pos;
    wsSend({ type: 'move', word });
    return;
  }
  let reason = null;
  if (!S.graph.set.has(word)) reason = `"${word.toUpperCase()}" is not in the dictionary.`;
  else if (!oneLetterApart(cur(), word)) reason = 'Change exactly one letter.';
  else if (g.path.includes(word)) reason = 'You already used that word.';
  if (reason) {
    sfx('error');
    setMsg(reason, 'bad');
    shakeCurrent();
    return;
  }
  g.path.push(word);
  g.steps += 1;
  g.sel = null;
  g.hint = null;
  g.flip = [pos];
  g.defWord = word;
  showMeaning(word);
  sfx('move');
  setMsg('', '');
  if (word === g.puzzle.target) finishSolo(true);
  else if (g.maxSteps && g.steps >= g.maxSteps) finishSolo(false, `Out of steps (${g.maxSteps})!`);
  else updateGame();
}

function doUndo() {
  const g = S.g;
  if (!g || g.status !== 'playing' || g.path.length < 2) return;
  if (g.kind === 'multi') return wsSend({ type: 'undo' });
  g.path.pop();
  g.hint = null;
  g.sel = null;
  setMsg('Stepped back (your step count stays).', '');
  updateGame();
}

function doHint() {
  const g = S.g;
  if (!g || g.status !== 'playing' || g.watching) return;
  const word = cur();
  if (g.hintsLeft <= 0) return setMsg('No hints left this round.', 'bad');
  if (matchingLetters(word, g.puzzle.target) < 2) {
    sfx('error');
    return setMsg('Hints unlock once 2 letters match the target word.', 'bad');
  }
  const blocked = new Set(g.path.slice(0, -1));
  const path = shortestPath(S.graph, word, g.puzzle.target, blocked);
  if (!path) return setMsg('Dead end! Use Undo to back up.', 'bad');
  const next = path[1];
  const pos = [...word].findIndex((c, i) => c !== next[i]);
  g.hint = { pos, letter: next[pos], word };
  g.hintsLeft -= 1;
  sfx('hint');
  setMsg(`Hint: change letter ${pos + 1} to “${next[pos].toUpperCase()}”.`, 'good');
  updateGame();
}

const defCache = new Map();
let defToken = 0;
async function showMeaning(word) {
  const box = $('#meaning');
  if (!box) return;
  const token = ++defToken;
  if (!word) {
    box.innerHTML = '<h3>Word meaning</h3><p class="muted">Make a move and the meaning of your new word shows up here. You can also tap any word in the ladder.</p>';
    return;
  }
  const head = `<h3>Word meaning</h3><div class="mword">${esc(word)}</div>`;
  let data = defCache.get(word);
  if (!data) {
    box.innerHTML = head + '<p class="muted">Looking it up…</p>';
    try {
      data = await fetch('/api/define?word=' + encodeURIComponent(word)).then((r) => r.json());
      defCache.set(word, data);
    } catch {
      data = { entries: [] };
    }
  }
  if (token !== defToken || !$('#meaning')) return;
  $('#meaning').innerHTML =
    head +
    (data.entries.length
      ? data.entries.map((e) => `<div class="def"><i>${esc(e.pos)}</i> ${esc(e.def.length > 220 ? e.def.slice(0, 217) + '…' : e.def)}${e.example ? `<div class="ex">“${esc(e.example.length > 140 ? e.example.slice(0, 137) + '…' : e.example)}”</div>` : ''}</div>`).join('')
      : '<p class="muted">No definition found for this word.</p>');
}

function updateGame() {
  const g = S.g;
  if (!g || S.screen !== 'game') return;
  const target = g.puzzle.target;
  const multi = g.kind === 'multi';
  const diff = DIFFICULTIES[g.difficulty]?.label || '';
  $('#hudL').innerHTML = `<span class="pill">${MODES[g.mode].label}</span><span class="pill">${esc(diff)}</span>${g.daily ? '<span class="pill">Daily</span>' : ''}${multi ? `<span class="pill">Round ${S.room.round}/${S.room.settings.rounds}</span>` : ''}<span class="pill">Shortest: ${g.puzzle.steps}</span>`;
  const stepsText = g.maxSteps ? `Steps ${g.steps}/${g.maxSteps}` : `Steps ${g.steps}`;
  $('#hudR').innerHTML = `<span class="pill ${g.maxSteps && g.maxSteps - g.steps <= 2 ? 'warn' : ''}">${stepsText}</span><span class="timer" id="clock"></span>`;
  updateClock();
  $('#goalStart').innerHTML = tilesHtml(g.puzzle.start, 'start');
  $('#goalTarget').innerHTML = tilesHtml(target, 'target');

  $('#play').hidden = g.watching;
  $('#watching').hidden = !g.watching;
  const ladder = $('#ladder');
  ladder.innerHTML = g.path
    .map((w, i) => {
      const prev = g.path[i - 1];
      return `<div class="rung" data-act="define" data-w="${esc(w)}" title="Show meaning"><span class="n">${i}</span>${[...w].map((c, k) => `<span class="t ${prev && prev[k] !== c ? 'changed' : ''} ${i === 0 ? 'start' : ''}">${esc(c)}</span>`).join('')}</div>`;
    })
    .join('');
  ladder.scrollTop = ladder.scrollHeight;

  if (!g.watching) {
    const word = cur();
    const playing = g.status === 'playing';
    $('#current').innerHTML = [...word]
      .map((c, i) => {
        const hint = g.hint && g.hint.word === word && g.hint.pos === i;
        return `<button class="t ${word[i] === target[i] ? 'match' : ''} ${g.sel === i ? 'sel' : ''} ${hint ? 'hinted' : ''} ${g.flip.includes(i) ? 'flip' : ''}" data-act="tile" data-i="${i}" aria-label="Letter ${i + 1}: ${c}" ${playing ? '' : 'disabled'}>${esc(c)}${hint ? `<span class="hint-badge">${esc(g.hint.letter.toUpperCase())}</span>` : ''}</button>`;
      })
      .join('');
    g.flip = [];
    const unlocked = matchingLetters(word, target) >= 2;
    const hb = $('#hintBtn');
    hb.textContent = `${unlocked ? '💡' : '🔒'} Hint (${g.hintsLeft})`;
    hb.title = unlocked ? 'Reveal which letter to change next' : 'Hints unlock once 2 letters match the target word';
    hb.disabled = !playing || g.hintsLeft <= 0;
    $('#kb').querySelectorAll('.key').forEach((k) => (k.disabled = !playing));
    $('[data-act=undo]').disabled = !playing || g.path.length < 2;
    $('#msg').textContent = g.msg;
    $('#msg').className = 'msg ' + g.msgCls;
  }

  if (multi) $('#plist').innerHTML = playerListHtml(S.room, true);
  renderOverlay();
}

function renderOverlay() {
  const g = S.g;
  const root = $('#overlayRoot');
  if (!root) return;
  if (!g.over) {
    root.innerHTML = '';
    return;
  }
  const o = g.over;
  if (!g.sounded) {
    g.sounded = true;
    sfx(o.sound || (g.status === 'won' ? 'win' : 'lose'));
  }
  const pathHtml = (o.sections || [])
    .map((sec) => `<div class="muted">${esc(sec.label)}</div><div class="path ${sec.best ? 'best' : ''}">${sec.path.map((w) => `<span>${esc(w)}</span>`).join('')}</div>`)
    .join('');
  const board = o.board ? `<div class="scoreboard">${o.board.map((b) => `<div><span>${esc(b.name)}${b.win ? ' 👑' : ''}</span><b>${b.score}</b></div>`).join('')}</div>` : '';
  root.innerHTML = `<div class="overlay"><div class="card stack" role="dialog" aria-label="Result">
    <h2>${esc(o.title)}</h2><div class="muted">${esc(o.detail || '')}</div>${pathHtml}${board}
    <div class="row" style="justify-content:center">${o.buttons}</div></div></div>`;
  root.querySelector('button')?.focus();
}

// ---------- multiplayer state ----------
function onState(room) {
  const prevKey = S.g && S.g.kind === 'multi' ? S.g.key : null;
  S.room = room;
  if (room.phase === 'lobby') {
    S.g = null;
    if (S.screen !== 'lobby') renderLobby();
    else updateLobby();
    return;
  }
  const mine = me();
  const key = room.code + ':' + room.round;
  const prev = prevKey === key ? S.g : null;
  const watching = !mine.inRound;
  const path = watching ? [] : mine.path || [room.puzzle.start];
  const g = prev || newGameModel({ kind: 'multi', key, sounded: false });
  Object.assign(g, {
    kind: 'multi',
    key,
    mode: 'timed',
    difficulty: room.settings.difficulty,
    puzzle: room.puzzle,
    watching,
    steps: mine.steps,
    endsAt: Date.now() + room.remainingMs,
  });
  if (!prev) g.startedAt = Date.now();
  if (path.join() !== g.path?.join()) {
    if (g.path && path.length > g.path.length && g.pendingFlip != null) g.flip = [g.pendingFlip];
    g.sel = null;
    g.hint = null;
    if (path.length > (g.path?.length || 0)) {
      sfx('move');
      setMsg('', '');
      g.defWord = path[path.length - 1];
      if (S.screen === 'game' && prevKey === key) showMeaning(g.defWord);
    }
  }
  g.path = path;
  g.pendingFlip = null;
  if (room.phase === 'playing') {
    g.status = 'playing';
    g.over = null;
  } else {
    g.endedAt = g.endedAt || Date.now();
    g.status = room.result.winnerId === mine.id ? 'won' : 'lost';
    g.over = multiOverlay(room, mine);
  }
  S.g = g;
  if (S.screen !== 'game' || prevKey !== key) mountGame();
  updateGame();
  startTimer();
}

function multiOverlay(room, mine) {
  const r = room.result;
  const winner = room.members.find((m) => m.id === r.winnerId);
  const final = room.phase === 'final';
  const board = room.members.filter((m) => m.role === 'player').sort((a, b) => b.score - a.score).map((m) => ({ name: m.name, score: m.score, win: final && m.score === Math.max(...room.members.map((x) => x.score)) && m.score > 0 }));
  let title;
  let sound;
  if (winner) {
    title = winner.id === mine.id ? 'You won the round! 🎉' : `${winner.name} won the round`;
    sound = winner.id === mine.id ? 'win' : 'lose';
  } else {
    title = "Time's up — nobody solved it";
    sound = 'lose';
  }
  if (mine.role === 'spectator') sound = 'move';
  let buttons;
  if (isHost()) {
    buttons = final
      ? '<button class="btn primary" data-act="start-room">Play again</button><button class="btn" data-act="to-lobby">Back to lobby</button>'
      : '<button class="btn primary" data-act="start-room">Next round</button><button class="btn" data-act="to-lobby">Back to lobby</button>';
  } else buttons = '<span class="muted">Waiting for the host…</span>';
  buttons += '<button class="btn" data-act="leave">Leave</button>';
  return {
    title: (final ? 'Final results — ' : '') + title,
    detail: final ? 'Thanks for playing!' : `Round ${room.round} of ${room.settings.rounds}.`,
    sections: [{ label: `It could have been done in ${r.solution.length - 1} steps:`, path: r.solution, best: true }],
    board,
    buttons,
    sound,
  };
}

// ---------- events ----------
function leaveToHome() {
  resetMulti();
  renderHome();
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const v = b.dataset.v;
  switch (b.dataset.act) {
    case 'home':
      return leaveToHome();
    case 'leave':
      return leaveToHome();
    case 'solo':
      return renderSetup();
    case 'set-mode':
      S.setup.mode = v;
      return renderSetup();
    case 'set-diff':
      S.setup.difficulty = v;
      return renderSetup();
    case 'start-solo':
      return startSolo();
    case 'again':
      return startSolo(S.setup, S.g.daily ? S.g.puzzle : null);
    case 'create': {
      const name = getName();
      if (name) enterRoom({ type: 'create', name });
      return;
    }
    case 'join': {
      const name = getName();
      const code = $('#code').value.trim().toUpperCase();
      if (!name) return;
      if (code.length !== 4) return toast('Enter the 4-letter room code.');
      enterRoom({ type: 'join', name, code, spectate: $('#spectate').checked });
      return;
    }
    case 'copy-code':
      navigator.clipboard?.writeText(S.room.code).then(() => toast('Room code copied.'), () => toast('Code: ' + S.room.code));
      return;
    case 'start-room':
      return wsSend({ type: 'start' });
    case 'to-lobby':
      return wsSend({ type: 'lobby' });
    case 'tile': {
      const g = S.g;
      if (!g || g.status !== 'playing') return;
      g.sel = g.sel === Number(b.dataset.i) ? null : Number(b.dataset.i);
      sfx('key');
      return updateGame();
    }
    case 'key':
      return pressLetter(b.dataset.k);
    case 'define':
      S.g.defWord = b.dataset.w;
      return showMeaning(b.dataset.w);
    case 'undo':
      return doUndo();
    case 'hint':
      return doHint();
  }
});

document.addEventListener('keydown', (e) => {
  if (S.screen !== 'game' || !S.g || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.matches?.('input, textarea, select')) return;
  const g = S.g;
  if (/^[a-zA-Z]$/.test(e.key)) pressLetter(e.key.toLowerCase());
  else if (/^[1-4]$/.test(e.key) && g.status === 'playing' && !g.watching) {
    g.sel = Number(e.key) - 1;
    updateGame();
  } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && g.status === 'playing' && !g.watching) {
    g.sel = g.sel === null ? (e.key === 'ArrowLeft' ? 3 : 0) : (g.sel + (e.key === 'ArrowLeft' ? 3 : 1)) % 4;
    updateGame();
  } else if (e.key === 'Backspace') doUndo();
  else if (e.key === 'Escape') {
    g.sel = null;
    updateGame();
  }
});

$('#homeBtn').addEventListener('click', leaveToHome);
const muteBtn = $('#muteBtn');
const showMute = () => (muteBtn.textContent = isMuted() ? '🔇' : '🔊');
muteBtn.addEventListener('click', () => {
  toggleMute();
  showMute();
});
showMute();

// ---------- boot ----------
async function boot() {
  app.innerHTML = '<div class="hero muted">Loading dictionary…</div>';
  try {
    const [words, common] = await Promise.all([fetch('/words.txt').then((r) => r.text()), fetch('/common.txt').then((r) => r.text())]);
    S.graph = buildGraph(parseWords(words), parseWords(common));
    renderHome();
  } catch {
    app.innerHTML = '<div class="hero">Could not load the dictionary. Is the server running?</div>';
  }
}
boot();
