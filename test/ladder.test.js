import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildGraph, parseWords, makePuzzle, shortestPath, oneLetterApart, matchingLetters, hashString, mulberry32, DIFFICULTIES } from '../shared/ladder.js';

const read = (f) => parseWords(fs.readFileSync(new URL('../data/' + f, import.meta.url), 'utf8'));
const graph = buildGraph(read('words.txt'), read('common.txt'));

test('oneLetterApart', () => {
  assert.ok(oneLetterApart('cold', 'cord'));
  assert.ok(!oneLetterApart('cold', 'cold'));
  assert.ok(!oneLetterApart('cold', 'core'));
});

test('matchingLetters counts in-place matches', () => {
  assert.equal(matchingLetters('cold', 'cord'), 3);
  assert.equal(matchingLetters('abcd', 'dcba'), 0);
});

test('puzzles are solvable and within the difficulty range', () => {
  for (const [name, { min, max }] of Object.entries(DIFFICULTIES)) {
    for (let i = 0; i < 25; i++) {
      const p = makePuzzle(graph, name);
      const path = shortestPath(graph, p.start, p.target);
      assert.ok(path, 'solvable');
      assert.equal(path.length - 1, p.steps);
      assert.ok(p.steps <= 12);
      assert.ok(p.steps >= Math.min(min, 6) || name === 'hard', `${name} steps ${p.steps}`);
      assert.ok(p.steps <= max);
      for (let k = 1; k < path.length; k++) assert.ok(oneLetterApart(path[k - 1], path[k]));
    }
  }
});

test('shortestPath respects blocked words', () => {
  const p = shortestPath(graph, 'cold', 'warm');
  assert.ok(p);
  const blocked = new Set([p[1]]);
  const q = shortestPath(graph, 'cold', 'warm', blocked);
  assert.ok(!q || !q.includes(p[1]));
});

test('daily seed is deterministic', () => {
  const a = makePuzzle(graph, 'medium', mulberry32(hashString('wordladder-2026-01-01')));
  const b = makePuzzle(graph, 'medium', mulberry32(hashString('wordladder-2026-01-01')));
  assert.deepEqual(a, b);
});
