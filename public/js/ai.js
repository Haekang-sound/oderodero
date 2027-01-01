// 혼자 두기의 상대. 판과 차례를 받아 둘 칸을 고른다.
import { legalMoves, flipsFor } from './othello.js';

export const LEVELS = { easy: '하', normal: '중', hard: '상' };

const HARD_MS = 900;
const WIN = 1000; // 끝난 판의 돌 한 개 차이. 어떤 중간 평가보다 크다.
const TIMEOUT = Symbol('timeout');

// 가장자리를 벽으로 두른 10x10 판에서 계산한다.
const DIRS = [-11, -10, -9, -1, 1, 9, 10, 11];
const pad = (i) => ((i >> 3) + 1) * 10 + (i & 7) + 1;
const WALL = 3;
// 귀, 그 귀에 붙은 변 두 칸, 대각선 안쪽 칸, 귀에서 뻗는 두 방향
const CORNERS = [
  [11, 12, 21, 22, 1, 10], [18, 17, 28, 27, -1, 10],
  [81, 82, 71, 72, 1, -10], [88, 87, 78, 77, -1, -10],
];
// 좋은 칸부터 살펴야 가지치기가 잘 된다.
const WORTH = [
  99, -8, 8, 6, 6, 8, -8, 99, -8, -24, -4, -3, -3, -4, -24, -8,
  8, -4, 7, 4, 4, 7, -4, 8, 6, -3, 4, 0, 0, 4, -3, 6,
  6, -3, 4, 0, 0, 4, -3, 6, 8, -4, 7, 4, 4, 7, -4, 8,
  -8, -24, -4, -3, -3, -4, -24, -8, 99, -8, 8, 6, 6, 8, -8, 99,
];
const WORTH_AT = new Int8Array(100);
for (let i = 0; i < 64; i++) WORTH_AT[pad(i)] = WORTH[i];
const ORDER = Array.from({ length: 64 }, (_, i) => pad(i)).sort((a, b) => WORTH_AT[b] - WORTH_AT[a]);

class Search {
  constructor(board, deadline = Infinity) {
    this.cells = new Int8Array(100).fill(WALL);
    board.forEach((c, i) => { this.cells[pad(i)] = c; });
    this.empties = board.filter((c) => !c).length;
    this.flipped = new Int8Array(2048);
    this.top = 0;
    this.nodes = 0;
    this.deadline = deadline;
  }

  /** 돌을 놓고 뒤집은 수를 돌려준다. 0이면 둘 수 없는 칸이고 판은 그대로다. */
  make(color, at) {
    const { cells, flipped } = this;
    const other = 3 - color;
    const start = this.top;
    for (const d of DIRS) {
      let p = at + d;
      if (cells[p] !== other) continue;
      do p += d; while (cells[p] === other);
      if (cells[p] !== color) continue;
      for (p -= d; p !== at; p -= d) {
        cells[p] = color;
        flipped[this.top++] = p;
      }
    }
    if (this.top > start) cells[at] = color;
    return this.top - start;
  }

  undo(color, at, n) {
    this.cells[at] = 0;
    while (n--) this.cells[this.flipped[--this.top]] = 3 - color;
  }

  can(color, at) {
    const { cells } = this;
    const other = 3 - color;
    for (const d of DIRS) {
      let p = at + d;
      if (cells[p] !== other) continue;
      do p += d; while (cells[p] === other);
      if (cells[p] === color) return true;
    }
    return false;
  }

  mobility(color) {
    let n = 0;
    for (const at of ORDER) if (!this.cells[at] && this.can(color, at)) n++;
    return n;
  }

  final(color) {
    let diff = 0;
    for (const at of ORDER) if (this.cells[at]) diff += this.cells[at] === color ? 1 : -1;
    return diff * WIN;
  }

  /** color가 보기에 지금 판이 얼마나 좋은지. 돌 수보다 둘 곳의 수와 귀를 본다. */
  evaluate(color) {
    const { cells } = this;
    const other = 3 - color;
    const mine = this.mobility(color);
    const theirs = this.mobility(other);
    if (!mine && !theirs) return this.final(color);
    let score = (80 * (mine - theirs)) / (mine + theirs + 2);

    let open = 0;
    let exposed = 0;
    for (const at of ORDER) {
      const c = cells[at];
      if (!c) continue;
      for (const d of DIRS) {
        if (cells[at + d]) continue;
        open++;
        exposed += c === color ? 1 : -1;
        break;
      }
    }
    if (open) score -= (35 * exposed) / open;

    for (const [corner, edgeA, edgeB, inner, stepA, stepB] of CORNERS) {
      const c = cells[corner];
      if (!c) {
        // 빈 귀 옆에 두면 상대에게 귀를 내주기 쉽다.
        for (const [at, cost] of [[inner, 28], [edgeA, 12], [edgeB, 12]]) {
          if (cells[at]) score += cells[at] === color ? -cost : cost;
        }
        continue;
      }
      const sign = c === color ? 1 : -1;
      score += 85 * sign;
      // 귀에서 이어진 같은 색 돌은 다시 뒤집히지 않는다.
      for (const step of [stepA, stepB]) {
        for (let p = corner + step, n = 0; cells[p] === c && n < 6; p += step, n++) score += 9 * sign;
      }
    }
    return score;
  }

  negamax(color, depth, alpha, beta, passed) {
    if ((++this.nodes & 255) === 0 && performance.now() > this.deadline) throw TIMEOUT;
    if (depth <= 0) return this.evaluate(color);
    const other = 3 - color;
    let best = -Infinity;
    for (const at of depth >= 4 ? this.sorted(color) : ORDER) {
      if (this.cells[at]) continue;
      const n = this.make(color, at);
      if (!n) continue;
      let score;
      if (best === -Infinity) score = -this.negamax(other, depth - 1, -beta, -alpha, false);
      else {
        score = -this.negamax(other, depth - 1, -alpha - 1, -alpha, false);
        if (score > alpha && score < beta) score = -this.negamax(other, depth - 1, -beta, -alpha, false);
      }
      this.undo(color, at, n);
      if (score > best) best = score;
      if (score > alpha) alpha = score;
      if (alpha >= beta) return best;
    }
    if (best > -Infinity) return best;
    return passed ? this.final(color) : -this.negamax(other, depth, -beta, -alpha, true);
  }

  /** 상대가 둘 곳이 적어지는 수부터 본다. */
  sorted(color) {
    const moves = [];
    for (const at of ORDER) {
      if (this.cells[at]) continue;
      const n = this.make(color, at);
      if (!n) continue;
      moves.push({ at, key: this.mobility(3 - color) * 4 - WORTH_AT[at] / 4 });
      this.undo(color, at, n);
    }
    return moves.sort((a, b) => a.key - b.key).map((m) => m.at);
  }

  value(color, at, depth, alpha = -Infinity, beta = Infinity) {
    const n = this.make(color, at);
    const score = -this.negamax(3 - color, depth - 1, -beta, -alpha, false);
    this.undo(color, at, n);
    return score;
  }
}

function shuffled(list) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** 하: 가끔 아무 데나 두고, 보통은 당장 많이 뒤집히는 곳에 둔다. */
function easy(board, color, moves) {
  if (Math.random() < 0.3) return moves[0];
  return moves.reduce((a, b) => (flipsFor(board, color, b).length > flipsFor(board, color, a).length ? b : a));
}

/** 중: 세 수 앞을 보고, 비슷하게 좋은 수 가운데 하나를 고른다. */
function normal(board, color, moves) {
  const search = new Search(board);
  const depth = search.empties <= 6 ? search.empties : 3;
  const scored = moves.map((i) => ({ i, score: search.value(color, pad(i), depth) }));
  const best = Math.max(...scored.map((m) => m.score));
  return scored.find((m) => m.score >= best - 6).i;
}

/** 상: 정해진 시간 동안 한 수씩 더 깊이 본다. 끝이 가까우면 끝까지 읽는다. */
function hard(board, color, moves, ms) {
  let order = moves.slice().sort((a, b) => WORTH[b] - WORTH[a]);
  const { empties } = new Search(board);
  const deadline = performance.now() + ms;
  for (let depth = 2; depth <= Math.max(2, empties); depth++) {
    const search = new Search(board, deadline);
    let alpha = -Infinity;
    let best = order[0];
    let done = true;
    try {
      for (const i of order) {
        const score = search.value(color, pad(i), depth, alpha);
        if (score > alpha) {
          alpha = score;
          best = i;
        }
      }
    } catch (error) {
      if (error !== TIMEOUT) throw error;
      done = false;
    }
    order = [best, ...order.filter((i) => i !== best)];
    if (!done) break;
  }
  return order[0];
}

export function chooseMove(board, color, level, ms = HARD_MS) {
  const moves = shuffled(legalMoves(board, color));
  if (moves.length < 2) return moves[0] ?? null;
  if (level === 'easy') return easy(board, color, moves);
  if (level === 'normal') return normal(board, color, moves);
  return hard(board, color, moves, ms);
}
