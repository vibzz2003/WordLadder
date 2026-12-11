// Shared word-ladder logic: runs in Node (server, tests) and in the browser.

export const DIFFICULTIES = {
  easy: { label: 'Easy', min: 3, max: 5 },
  medium: { label: 'Medium', min: 6, max: 8 },
  hard: { label: 'Hard', min: 9, max: 12 },
};
export const MAX_STEPS = 12;
export const TIMED_SECONDS = 60;

export function parseWords(text) {
  return text
    .split(/\s+/)
    .map((w) => w.trim().toLowerCase())
    .filter((w) => /^[a-z]{4}$/.test(w));
}

export function buildGraph(words, common = null) {
  const list = [...new Set(words)];
  const set = new Set(list);
  const buckets = new Map();
  for (const w of list) {
    for (let i = 0; i < 4; i++) {
      const k = w.slice(0, i) + '_' + w.slice(i + 1);
      let b = buckets.get(k);
      if (!b) buckets.set(k, (b = []));
      b.push(w);
    }
  }
  const adj = new Map();
  for (const w of list) {
    const n = [];
    for (let i = 0; i < 4; i++) {
      for (const x of buckets.get(w.slice(0, i) + '_' + w.slice(i + 1))) if (x !== w) n.push(x);
    }
    adj.set(w, n);
  }
  const graph = { words: list, set, adj, pool: null };
  graph.pool = buildPool(graph, common ? new Set(common) : null);
  return graph;
}

// Words that may be chosen as a puzzle start/target: inside the largest
// connected component, in the common-word list and reasonably connected.
function buildPool(graph, common) {
  const seen = new Set();
  let best = [];
  for (const w of graph.words) {
    if (seen.has(w)) continue;
    const comp = [w];
    seen.add(w);
    for (let i = 0; i < comp.length; i++) {
      for (const n of graph.adj.get(comp[i])) {
        if (!seen.has(n)) {
          seen.add(n);
          comp.push(n);
        }
      }
    }
    if (comp.length > best.length) best = comp;
  }
  const pool = best.filter((w) => (!common || common.has(w)) && graph.adj.get(w).length >= 3);
  return pool.length > 50 ? pool : best;
}

export function oneLetterApart(a, b) {
  if (a.length !== 4 || b.length !== 4) return false;
  let diff = 0;
  for (let i = 0; i < 4; i++) if (a[i] !== b[i]) diff++;
  return diff === 1;
}

export function bfsDistances(graph, src) {
  const dist = new Map([[src, 0]]);
  const q = [src];
  for (let i = 0; i < q.length; i++) {
    const w = q[i];
    for (const n of graph.adj.get(w) || []) {
      if (!dist.has(n)) {
        dist.set(n, dist.get(w) + 1);
        q.push(n);
      }
    }
  }
  return dist;
}

// Shortest path from -> to (inclusive), never stepping on `blocked` words.
export function shortestPath(graph, from, to, blocked = new Set()) {
  if (from === to) return [from];
  const prev = new Map([[from, null]]);
  const q = [from];
  for (let i = 0; i < q.length; i++) {
    const w = q[i];
    for (const n of graph.adj.get(w) || []) {
      if (prev.has(n) || blocked.has(n)) continue;
      prev.set(n, w);
      if (n === to) {
        const path = [n];
        for (let p = w; p !== null; p = prev.get(p)) path.push(p);
        return path.reverse();
      }
      q.push(n);
    }
  }
  return null;
}

export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Returns { start, target, steps, path } where steps = length of the shortest ladder.
export function makePuzzle(graph, difficulty = 'medium', rand = Math.random) {
  const { min, max } = DIFFICULTIES[difficulty] || DIFFICULTIES.medium;
  const pool = graph.pool;
  let fallback = null;
  for (let attempt = 0; attempt < 400; attempt++) {
    const start = pool[Math.floor(rand() * pool.length)];
    const dist = bfsDistances(graph, start);
    const inRange = [];
    let far = null;
    for (const w of pool) {
      const d = dist.get(w);
      if (d === undefined) continue;
      if (d >= min && d <= max) inRange.push(w);
      if (d <= max && (!far || d > far.d)) far = { w, d };
    }
    if (inRange.length) {
      const target = inRange[Math.floor(rand() * inRange.length)];
      return finish(graph, start, target);
    }
    if (far && (!fallback || far.d > fallback.d)) fallback = { start, target: far.w, d: far.d };
  }
  return finish(graph, fallback.start, fallback.target);
}

function finish(graph, start, target) {
  const path = shortestPath(graph, start, target);
  return { start, target, steps: path.length - 1, path };
}

// Number of letters already in the right place compared with the target.
export function matchingLetters(word, target) {
  let n = 0;
  for (let i = 0; i < 4; i++) if (word[i] === target[i]) n++;
  return n;
}
