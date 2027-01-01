// 혼자 두기. 방장과 같은 심판을 쓰고, 참가자 자리에 AI가 앉는다.
import { Room } from './room.js';
import { TurnClock } from './clock.js';
import { chooseMove } from './ai.js';

const THINK_MS = 900; // 뒤집히는 모습이 보이도록 최소한 이만큼은 기다린다.

/** 따로 도는 일꾼에게 계산을 맡기고, 쓸 수 없는 브라우저면 직접 계산한다. */
export function createThinker() {
  let worker = null;
  let waiting = null;
  const fallback = () => {
    worker?.terminate();
    worker = null;
    if (waiting) waiting.resolve(chooseMove(waiting.board, waiting.color, waiting.level));
    waiting = null;
  };
  try {
    worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.id !== waiting?.id) return;
      waiting.resolve(data.index);
      waiting = null;
    };
    worker.onerror = fallback;
  } catch { /* 아래에서 직접 계산한다. */ }
  let id = 0;
  return {
    think: (board, color, level) => new Promise((resolve) => {
      waiting = { id: ++id, board, color, level, resolve };
      if (worker) worker.postMessage({ id, board, color, level });
      else fallback();
    }),
    stop: () => worker?.terminate(),
  };
}

export class SoloSession {
  constructor({ level, saved, photo = null, onChange, thinker = createThinker() }) {
    this.onChange = onChange;
    this.photo = photo;
    this.level = saved?.level ?? level;
    this.room = new Room(saved?.room);
    this.room.start();
    this.thinker = thinker;
    this.closed = false;
    this.hidden = false;
    this.clock = new TurnClock(() => { if (this.room.autoPlay()) this.emit(); });
    this.emit();
  }

  emit() {
    if (this.closed) return;
    const { game, round } = this.room;
    const key = `${round}:${game.ply}`;
    this.clock.sync(key, !game.over && !this.hidden);
    const room = this.room.snapshot();
    this.onChange({
      role: 'host',
      solo: true,
      level: this.level,
      phase: 'playing',
      online: true,
      me: room.hostColor,
      faces: { host: this.photo, guest: null },
      clock: this.clock.snapshot(),
      room,
    });
    if (!game.over && game.turn === this.room.colorOf('guest') && this.thinking !== key) this.answer(key);
  }

  async answer(key) {
    this.thinking = key;
    const { board, turn, ply } = this.room.game;
    const [index] = await Promise.all([
      this.thinker.think(board, turn, this.level),
      new Promise((resolve) => { setTimeout(resolve, THINK_MS); }),
    ]);
    if (this.closed || this.thinking !== key) return;
    if (this.room.play('guest', index, ply)) this.emit();
  }

  play(index, ply) {
    if (this.room.play('host', index, ply)) this.emit();
  }

  rematch() {
    this.room.askRematch('guest');
    if (this.room.askRematch('host')) this.emit();
  }

  /** 다른 앱을 보는 동안에는 시계를 멈춘다. */
  setHidden(hidden) {
    this.hidden = hidden;
    this.emit();
  }

  wake() {}

  leave() {
    this.closed = true;
    this.clock.stop();
    this.thinker.stop();
    this.onChange({ phase: 'closed', reason: 'left' });
  }

  save() {
    return { role: 'solo', level: this.level, room: this.room.snapshot() };
  }
}
