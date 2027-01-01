import test from 'node:test';
import assert from 'node:assert/strict';
import { HostSession, GuestSession } from '../public/js/session.js';
import { SoloSession } from '../public/js/solo.js';
import { chooseMove } from '../public/js/ai.js';
import { TURN_MS } from '../public/js/clock.js';
import { EMOTE_GAP_MS } from '../public/js/emotes.js';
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

/** 실제처럼 조금씩 시간을 흘려보낸다. */
async function pass(t, ms) {
  for (let i = 0; i < ms; i += 250) {
    t.mock.timers.tick(250);
    await settle();
  }
}

async function table(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  const Peer = fakeNetwork();
  const seen = {};
  const host = new HostSession({ Peer, onChange: (v) => { seen.host = v; } });
  await settle();
  assert.equal(seen.host.phase, 'waiting');
  const emotes = [];
  host.onEmote = (e) => emotes.push(['host', e.from, e.id]);
  const join = (name, saved) => new GuestSession({
    Peer, code: host.code, saved,
    onChange: (v) => { seen[name] = v; },
    onEmote: (e) => emotes.push([name, e.from, e.id]),
  });
  const guest = join('guest');
  await settle();
  return { Peer, seen, host, guest, join, emotes };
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

test('세 번째부터는 관전자로 들어와 같은 판을 보지만 둘 수 없다', async (t) => {
  const { seen, host, guest, join } = await table(t);
  host.play(19, 0);
  await settle();
  const third = join('third');
  await settle();
  assert.equal(seen.third.role, 'watch');
  assert.deepEqual(seen.third.room, seen.host.room);
  assert.equal(seen.host.watchers, 1);
  third.play(18, 1);
  third.rematch();
  third.emote(0);
  third.sit();
  await settle();
  assert.equal(seen.host.room.game.ply, 1);
  assert.equal(seen.guest.role, 'guest');
  guest.play(18, 1);
  await settle();
  assert.equal(seen.third.room.game.ply, 2);
  third.leave();
  await settle();
  assert.equal(seen.host.watchers, 0);
  assert.equal(seen.host.online, true);
});

test('관전석은 여덟 명까지다', async (t) => {
  const { seen, join } = await table(t);
  for (let i = 0; i < 9; i++) join(`w${i}`);
  await settle();
  assert.equal(seen.host.watchers, 8);
  assert.deepEqual(seen.w8, { phase: 'closed', reason: 'full' });
});

test('참가자가 잠깐 끊긴 사이에는 자리를 빼앗기지 않고, 오래 비면 관전자가 이어 둔다', async (t) => {
  const { seen, host, guest, join } = await table(t);
  host.play(19, 0);
  const watcher = join('watcher');
  await settle();
  guest.closed = true;
  guest.peer.destroy();
  await settle();
  watcher.sit();
  await settle();
  assert.equal(seen.watcher.role, 'watch');
  assert.equal(seen.watcher.seatOpen, false);
  await pass(t, 10000);
  assert.equal(seen.watcher.seatOpen, true);
  watcher.sit();
  await settle();
  assert.equal(seen.watcher.role, 'guest');
  assert.equal(seen.watcher.me, WHITE);
  assert.equal(seen.host.online, true);
  assert.equal(seen.host.room.game.ply, 1);
});

test('끊겼다 돌아온 관전자는 빈자리가 있어도 관전자로 남는다', async (t) => {
  const { seen, guest, join } = await table(t);
  const watcher = join('watcher');
  await settle();
  guest.leave();
  watcher.conn.close();
  await settle();
  await pass(t, 2500);
  assert.equal(seen.watcher.role, 'watch');
  assert.equal(seen.watcher.phase, 'waiting');
  assert.equal(seen.watcher.seatOpen, true);
});

test('이모티콘은 모두에게 한 번씩 가고, 연타와 없는 번호는 막힌다', async (t) => {
  const { host, guest, join, emotes } = await table(t);
  join('third');
  await settle();
  guest.emote(2);
  guest.emote(3);
  for (const bad of [99, -1, 'x', null]) host.emote(bad);
  host.emote(0);
  await settle();
  assert.deepEqual(emotes.map(String).sort(),
    ['guest,guest,2', 'guest,host,0', 'host,guest,2', 'host,host,0', 'third,guest,2', 'third,host,0']);
  await pass(t, EMOTE_GAP_MS);
  guest.emote(3);
  await settle();
  assert.equal(emotes.length, 9);
});

test('프로필 사진은 대국자 것만 모두에게 보이고, 이상한 값은 버린다', async (t) => {
  const { Peer, seen, host, guest } = await table(t);
  guest.leave();
  await settle();
  const jpeg = (c) => `data:image/jpeg;base64,${c.repeat(40)}`;
  host.photo = jpeg('H');
  const join = (name, photo) => new GuestSession({ Peer, code: host.code, photo, onChange: (v) => { seen[name] = v; } });
  const second = join('second', jpeg('G'));
  await settle();
  join('watcher', 'javascript:alert(1)');
  await settle();
  const faces = { host: jpeg('H'), guest: jpeg('G') };
  assert.deepEqual(seen.host.faces, faces);
  assert.deepEqual(seen.second.faces, faces);
  assert.deepEqual(seen.watcher.faces, faces);
  second.leave();
  await settle();
  join('bad', `data:image/svg+xml;base64,${'A'.repeat(40)}`);
  await settle();
  assert.equal(seen.host.faces.guest, null);
  assert.equal(seen.watcher.faces.guest, null);
});

test('제한 시간이 지나면 방장 폰이 대신 두고, 끊긴 동안에는 시계가 멈춘다', async (t) => {
  const { seen, host, guest } = await table(t);
  await pass(t, TURN_MS - 1000);
  assert.equal(seen.host.room.game.ply, 0);
  await pass(t, 1500);
  assert.equal(seen.host.room.game.ply, 1);
  assert.equal(seen.guest.room.autoPly, 1);
  assert.equal(seen.guest.clock.left, TURN_MS);
  await pass(t, 5000);
  guest.closed = true;
  guest.peer.destroy();
  await settle();
  const { left } = seen.host.clock;
  assert.equal(seen.host.clock.running, false);
  await pass(t, TURN_MS * 2);
  assert.equal(seen.host.room.game.ply, 1);
  assert.equal(host.clock.left, left);
});

test('혼자 두기: AI가 끝까지 응수하고, 다음 판은 흑백이 바뀐다', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  let view;
  const thinker = { think: async (...args) => chooseMove(...args), stop() {} };
  let solo = new SoloSession({ level: 'easy', thinker, onChange: (v) => { view = v; } });
  const finish = async () => {
    while (!view.room.game.over) {
      const { board, turn, ply } = view.room.game;
      if (turn === view.me) solo.play(legalMoves(board, turn)[0], ply);
      else await pass(t, 1000);
      assert.ok(view.room.game.ply > ply);
    }
  };
  solo.play(19, 0);
  // 도중에 새로고침해도 이어진다.
  const saved = JSON.parse(JSON.stringify(solo.save()));
  solo.leave();
  solo = new SoloSession({ saved, thinker, onChange: (v) => { view = v; } });
  assert.equal(view.level, 'easy');
  await finish();
  solo.rematch();
  assert.equal(view.me, WHITE);
  await finish();
  assert.equal(view.room.round, 2);
  const { wins } = view.room;
  assert.equal(wins.host + wins.guest + wins.draw, 2);
  solo.leave();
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
  assert.equal(seen.lost.phase, 'joining'); // 누르자마자 찾는 화면이 뜬다.
  assert.equal(seen.lost.failures, 0);
  await settle();
  assert.equal(seen.lost.phase, 'joining');
  assert.equal(seen.lost.failures, 1);
  lost.leave();
});
