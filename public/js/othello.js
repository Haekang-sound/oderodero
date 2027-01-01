// 오셀로 규칙. 화면과 통신을 모르는 순수 함수만 둔다.
export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;

const DIRECTIONS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];

export const opponent = (color) => 3 - color;

export function newGame() {
  const board = Array(64).fill(EMPTY);
  board[27] = board[36] = WHITE;
  board[28] = board[35] = BLACK;
  return { board, turn: BLACK, ply: 0, last: null, passed: null, over: false };
}

/** index에 두면 뒤집히는 칸 목록. 둘 수 없는 자리면 빈 배열. */
export function flipsFor(board, color, index) {
  if (!Number.isInteger(index) || index < 0 || index > 63 || board[index] !== EMPTY) return [];
  const row = index >> 3;
  const col = index & 7;
  const flips = [];
  for (const [dr, dc] of DIRECTIONS) {
    const line = [];
    let r = row + dr;
    let c = col + dc;
    while (r >= 0 && r < 8 && c >= 0 && c < 8 && board[r * 8 + c] === opponent(color)) {
      line.push(r * 8 + c);
      r += dr;
      c += dc;
    }
    if (line.length && r >= 0 && r < 8 && c >= 0 && c < 8 && board[r * 8 + c] === color) flips.push(...line);
  }
  return flips;
}

export function legalMoves(board, color) {
  const moves = [];
  for (let i = 0; i < 64; i++) if (flipsFor(board, color, i).length) moves.push(i);
  return moves;
}

/** 한 수를 둔 새 상태. 둘 수 없는 수면 null. 상대가 둘 곳이 없으면 차례를 자동으로 넘긴다. */
export function applyMove(state, index) {
  if (state.over) return null;
  const flips = flipsFor(state.board, state.turn, index);
  if (!flips.length) return null;
  const board = state.board.slice();
  for (const i of [index, ...flips]) board[i] = state.turn;

  const other = opponent(state.turn);
  const next = { board, turn: other, ply: state.ply + 1, last: index, passed: null, over: false };
  if (!legalMoves(board, other).length) {
    if (legalMoves(board, state.turn).length) {
      next.turn = state.turn;
      next.passed = other;
    } else {
      next.over = true;
    }
  }
  return next;
}

export function count(board) {
  let black = 0;
  let white = 0;
  for (const c of board) {
    if (c === BLACK) black++;
    else if (c === WHITE) white++;
  }
  return { black, white };
}

/** 이긴 색. 비기면 0. */
export function winner(board) {
  const { black, white } = count(board);
  return black === white ? 0 : black > white ? BLACK : WHITE;
}
