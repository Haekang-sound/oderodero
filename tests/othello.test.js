import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, applyMove, legalMoves, count, winner, BLACK, WHITE } from '../public/js/othello.js';

const at = (name) => (Number(name[1]) - 1) * 8 + name.charCodeAt(0) - 97;
const boardOf = (rows) => [...rows.join('')].map((c) => ({ '.': 0, B: BLACK, W: WHITE })[c]);

function perft(state, depth) {
  if (depth === 0 || state.over) return 1;
  return legalMoves(state.board, state.turn).reduce((n, i) => n + perft(applyMove(state, i), depth - 1), 0);
}

test('수순별 경우의 수가 공인된 값과 같다', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((d) => perft(newGame(), d)),
    [4, 12, 56, 244, 1396, 8200, 55092]);
});

test('아홉 수 만에 흑이 전멸승한다', () => {
  let s = newGame();
  for (const m of ['e6', 'f4', 'e3', 'f6', 'g5', 'd6', 'e7', 'f5', 'c5']) s = applyMove(s, at(m));
  assert.equal(s.over, true);
  assert.deepEqual(count(s.board), { black: 13, white: 0 });
  assert.equal(winner(s.board), BLACK);
});

test('둘 곳이 없는 쪽은 차례가 넘어간다', () => {
  const empty = '........';
  const board = boardOf(['.WB.....', empty, 'BW......', empty, empty, empty, empty, empty]);
  const s = applyMove({ ...newGame(), board, turn: BLACK }, at('a1'));
  assert.equal(s.turn, BLACK);
  assert.equal(s.passed, WHITE);
  assert.equal(s.over, false);
});

test('잘못된 자리는 거절한다', () => {
  for (const bad of [0, 27, -1, 64, 1.5, '19', null, undefined]) assert.equal(applyMove(newGame(), bad), null);
});
