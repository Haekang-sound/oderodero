import test from 'node:test';
import assert from 'node:assert/strict';
import { HostSession, GuestSession } from '../public/js/session.js';
import { legalMoves, BLACK, WHITE } from '../public/js/othello.js';

// 외부 서버 없이 PeerJS와 같은 모양으로 움직이는 가짜 연결.
function fakeNetwork() {
  const peers = new Map();
  class Emitter {
    handlers = {};
    on(name, fn) { (this.handlers[name] ??= []).push(fn); }
    fire(name, value) { for (const fn of this.handlers[name] ?? []) fn(value); }
  }
  class Conn extends Emitter {
    open = true;
    send(m) { const copy = JSON.parse(JSON.stringify(m)); queueMicrotask(() => this.other.open && this.other.fire('data', copy)); }
    close() {
      if (!this.open) return;
      this.open = this.other.open = false;
      queueMicrotask(() => { this.fire('close'); this.other.fire('close'); });
    }
  }
  return class Peer extends Emitter {
    conns = [];
    disconnected = false;
    destroyed = false;
    constructor(id) {
      super();
      this.id = typeof id === 'string' ? id : Symbol('guest');
      peers.set(this.id, this);
      queueMicrotask(() => this.fire('open', this.id));
    }
    connect(id) {
      const mine = new Conn();
      const target = peers.get(id);
      if (!target) { queueMicrotask(() => this.fire('error', { type: 'peer-unavailable' })); return mine; }
      const theirs = new Conn();
      mine.other = theirs;
      theirs.other = mine;
      this.conns.push(mine);
      target.conns.push(theirs);
      queueMicrotask(() => { target.fire('connection', theirs); mine.fire('open'); });
      return mine;
    }
    destroy() {
      this.destroyed = this.disconnected = true;
      if (peers.get(this.id) === this) peers.delete(this.id);
      for (const c of this.conns) c.close();
    }
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

async function table(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  const Peer = fakeNetwork();
  const seen = {};
  const host = new HostSession({ Peer, onChange: (v) => { seen.host = v; } });
  await settle();
  assert.equal(seen.host.phase, 'waiting');
  const join = (name, saved) => new GuestSession({ Peer, code: host.code, saved, onChange: (v) => { seen[name] = v; } });
  const guest = join('guest');
  await settle();
  return { Peer, seen, host, guest, join };
}

test('방에 들어가 끝까지 두면 두 화면이 계속 같다', async (t) => {
  const { seen, host, guest } = await table(t);
  assert.equal(seen.host.me, BLACK);
  assert.equal(seen.guest.me, WHITE);
  while (!seen.host.room.game.over) {
    const { board, turn, ply } = seen.host.room.game;
    (turn === seen.host.me ? host : guest).play(legalMoves(board, turn)[0], ply);
    await settle();
    assert.equal(seen.host.room.game.ply, ply + 1);
    assert.deepEqual(seen.guest.room, seen.host.room);
  }
  host.rematch();
  await settle();
  assert.equal(seen.guest.room.rematch.host, true);
  guest.rematch();
  await settle();
  assert.equal(seen.host.room.round, 2);
  assert.equal(seen.host.me, WHITE);
  assert.equal(seen.guest.me, BLACK);
});

test('상대 차례에 두거나 틀린 자리에 둔 요청은 방장이 거절한다', async (t) => {
  const { seen, host, guest } = await table(t);
  guest.play(19, 0);
  await settle();
  assert.equal(seen.host.room.game.ply, 0);
  host.play(19, 0);
  await settle();
  for (const bad of [0, 999, 'x', null]) guest.play(bad, 1);
  guest.play(18, 0);
  await settle();
  assert.equal(seen.host.room.game.ply, 1);
});

test('세 번째 사람은 들어올 수 없다', async (t) => {
  const { seen, join } = await table(t);
  join('third');
  await settle();
  assert.deepEqual(seen.third, { phase: 'closed', reason: 'full' });
  assert.equal(seen.host.online, true);
});

test('연결이 끊긴 참가자는 두던 판으로 자동 복귀한다', async (t) => {
  const { seen, host, guest } = await table(t);
  host.play(19, 0);
  await settle();
  guest.conn.close();
  await settle();
  assert.equal(seen.host.online, false);
  assert.equal(seen.guest.online, false);
  t.mock.timers.tick(2500);
  await settle();
  assert.equal(seen.host.online, true);
  assert.equal(seen.guest.online, true);
  assert.equal(seen.guest.room.game.ply, 1);
});

test('방장이 새로고침해도 같은 방 번호로 판이 이어진다', async (t) => {
  const { Peer, seen, host } = await table(t);
  host.play(19, 0);
  await settle();
  const saved = JSON.parse(JSON.stringify(host.save()));
  host.closed = true;
  host.peer.destroy();
  await settle();
  new HostSession({ Peer, saved, onChange: (v) => { seen.host = v; } });
  await settle();
  t.mock.timers.tick(2500);
  await settle();
  assert.equal(seen.host.code, saved.code);
  assert.equal(seen.host.online, true);
  assert.equal(seen.guest.room.game.ply, 1);
});

test('참가자가 나가면 방은 새 손님을 기다리고, 방장이 나가면 방이 닫힌다', async (t) => {
  const { seen, host, guest, join } = await table(t);
  guest.leave();
  await settle();
  assert.equal(seen.host.phase, 'waiting');
  assert.equal(seen.host.notice, 'guest-left');
  join('next');
  await settle();
  assert.equal(seen.host.phase, 'playing');
  host.leave();
  await settle();
  assert.deepEqual(seen.next, { phase: 'closed', reason: 'host-left' });
});

test('없는 방 번호는 계속 찾으며 실패 횟수를 알린다', async (t) => {
  const { Peer, seen } = await table(t);
  const lost = new GuestSession({ Peer, code: 'none', onChange: (v) => { seen.lost = v; } });
  await settle();
  assert.equal(seen.lost.phase, 'joining');
  assert.equal(seen.lost.failures, 1);
  lost.leave();
});
