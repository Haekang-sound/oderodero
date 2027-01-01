// 방장 폰에서만 도는 심판. 모든 수는 여기서 검사한 뒤에 반영된다.
import { newGame, applyMove, legalMoves, opponent, winner, BLACK } from './othello.js';

export class Room {
  constructor(saved) {
    if (saved) Object.assign(this, structuredClone(saved));
    else this.reset();
  }

  reset() {
    this.started = false;
    this.hostColor = BLACK;
    this.game = newGame();
    this.round = 1;
    this.wins = { host: 0, guest: 0, draw: 0 };
    this.rematch = { host: false, guest: false };
    this.autoPly = null;
  }

  start() {
    this.started = true;
  }

  colorOf(side) {
    return side === 'host' ? this.hostColor : opponent(this.hostColor);
  }

  /** ply는 둔 사람이 보고 있던 수순. 늦게 도착한 중복 입력을 걸러낸다. */
  play(side, index, ply) {
    if (!this.started || this.game.over) return false;
    if (this.game.turn !== this.colorOf(side) || ply !== this.game.ply) return false;
    const next = applyMove(this.game, index);
    if (!next) return false;
    this.game = next;
    if (next.over) {
      const won = winner(next.board);
      this.wins[!won ? 'draw' : won === this.hostColor ? 'host' : 'guest']++;
    }
    return true;
  }

  /** 제한 시간이 지나면 둘 수 있는 칸 가운데 아무 데나 대신 둔다. */
  autoPlay() {
    const { board, turn, ply } = this.game;
    const moves = legalMoves(board, turn);
    const side = turn === this.hostColor ? 'host' : 'guest';
    if (!this.play(side, moves[Math.floor(Math.random() * moves.length)], ply)) return false;
    this.autoPly = this.game.ply;
    return true;
  }

  /** 둘 다 원하면 흑백을 바꿔 새 판을 시작한다. */
  askRematch(side) {
    if (!this.started || !this.game.over || this.rematch[side]) return false;
    this.rematch[side] = true;
    if (this.rematch.host && this.rematch.guest) {
      this.rematch = { host: false, guest: false };
      this.hostColor = opponent(this.hostColor);
      this.game = newGame();
      this.autoPly = null;
      this.round++;
    }
    return true;
  }

  snapshot() {
    const { started, hostColor, game, round, wins, rematch, autoPly } = this;
    return structuredClone({ started, hostColor, game, round, wins, rematch, autoPly });
  }
}
