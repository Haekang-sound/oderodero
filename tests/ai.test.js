import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseMove, LEVELS } from '../public/js/ai.js';
import { newGame, applyMove, legalMoves, count, BLACK, WHITE } from '../public/js/othello.js';

function randomPosition(empties) {
  for (;;) {
    let s = newGame();
    while (!s.over && s.board.filter((c) => !c).length > empties) {
      const moves = legalMoves(s.board, s.turn);
      s = applyMove(s, moves[Math.floor(Math.random() * moves.length)]);
    }
    if (!s.over) return s;
  }
}

/** 규칙 코드만으로 끝까지 세어 본 최선의 돌 차이. */
function solve(s, color) {
  if (s.over) {
    const { black, white } = count(s.board);
    return color === BLACK ? black - white : white - black;
  }
  const values = legalMoves(s.board, s.turn).map((i) => solve(applyMove(s, i), color));
  return s.turn === color ? Math.max(...values) : Math.min(...values);
}

for (const level of Object.keys(LEVELS)) {
  test(`${LEVELS[level]} 난이도는 언제나 둘 수 있는 칸을 고른다`, () => {
    let s = newGame();
    while (!s.over) {
      const before = s.board.slice();
      const next = applyMove(s, chooseMove(s.board, s.turn, level, 15));
      assert.ok(next);
      assert.deepEqual(s.board, before);
      s = next;
    }
  });
}

test('중과 상은 끝내기를 정확히 읽는다', () => {
  for (let n = 0; n < 40; n++) {
    const s = randomPosition(6);
    const best = solve(s, s.turn);
    for (const level of ['normal', 'hard']) {
      const value = solve(applyMove(s, chooseMove(s.board, s.turn, level, 2000)), s.turn);
      // 중은 거의 같은 점수면 섞어 고르지만, 돌 한 개 차이는 놓치지 않는다.
      assert.equal(value, best);
    }
  }
});

test('둘 곳이 없으면 null', () => {
  assert.equal(chooseMove(Array(64).fill(WHITE), BLACK, 'hard'), null);
});
