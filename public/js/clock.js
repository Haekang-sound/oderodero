// 한 수 제한 시간. 방장 폰(또는 혼자 두는 폰)에서만 잰다.
export const TURN_MS = 30000;
const TICK_MS = 250;
const GRACE_MS = 500; // 마지막 순간에 둔 수가 도착할 여유

export class TurnClock {
  constructor(onTimeout) {
    this.left = TURN_MS;
    this.running = false;
    this.before = Date.now();
    this.timer = setInterval(() => {
      this.advance();
      if (this.running && this.left <= -GRACE_MS) {
        this.running = false;
        onTimeout();
      }
    }, TICK_MS);
  }

  advance() {
    const now = Date.now();
    // 폰이 잠들어 멈춰 있던 시간은 세지 않는다.
    if (this.running) this.left -= Math.min(now - this.before, 1500);
    this.before = now;
  }

  /** key가 바뀌면 새 차례이므로 처음부터 잰다. */
  sync(key, running) {
    this.advance();
    if (key !== this.key) {
      this.key = key;
      this.left = TURN_MS;
    }
    this.running = running;
  }

  snapshot() {
    return { left: Math.max(0, this.left), running: this.running, total: TURN_MS };
  }

  stop() { clearInterval(this.timer); }
}
