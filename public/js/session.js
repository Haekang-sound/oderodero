// 폰 사이의 연결. HostSession은 방을 열고 판정하며, GuestSession(참가자·관전자)은 요청만 보낸다.
import { Room } from './room.js';
import { TurnClock } from './clock.js';
import { EMOTES, EMOTE_GAP_MS } from './emotes.js';
import { cleanPhoto } from './profile.js';
import { opponent } from './othello.js';

const PROTOCOL = 2;
const MAX_WATCHERS = 8;
const SEAT_HOLD_MS = 10000; // 끊긴 참가자의 자리를 남겨 두는 시간
const PING_MS = 3000;
const LOST_MS = 10000;
const RETRY_MS = 2500;
const CONNECT_MS = 12000;

const peerId = (code) => `oderodero-room-${code}`;

export function randomDigits(length) {
  let out = '';
  while (out.length < length) {
    for (const n of crypto.getRandomValues(new Uint8Array(length))) {
      if (n < 250 && out.length < length) out += n % 10;
    }
  }
  return out;
}

export function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');
}

/** 일정 간격으로 tick을 부르고, 상대 신호가 끊기면 알린다. */
class Heartbeat {
  constructor(tick, lost) {
    this.seen();
    this.before = Date.now();
    this.timer = setInterval(() => {
      const now = Date.now();
      // 폰이 잠들었다 깨면 타이머가 멈춰 있던 시간은 빼고 센다.
      if (now - this.before > PING_MS * 2) this.lastSeen = now;
      this.before = now;
      if (now - this.lastSeen > LOST_MS) lost();
      else tick();
    }, PING_MS);
  }
  seen() { this.lastSeen = Date.now(); }
  stop() { clearInterval(this.timer); }
}

function send(conn, message) {
  if (conn?.open) conn.send(message);
}

export class HostSession {
  /** saved가 있으면 새로고침 전의 방을 그대로 이어 연다. */
  constructor({ Peer, saved, photo = null, onChange, onEmote = () => {} }) {
    this.Peer = Peer;
    this.onChange = onChange;
    this.onEmote = onEmote;
    this.resumed = Boolean(saved);
    this.code = saved?.code ?? randomDigits(6);
    this.peerToken = saved?.peerToken ?? randomToken();
    this.guestToken = saved?.guestToken ?? null;
    this.room = new Room(saved?.room);
    this.photo = photo;
    this.members = new Map(); // 들어와 있는 연결 → { token, photo, heartbeat }
    this.guest = null; // 그중 대국 자리에 앉은 연결
    this.emotedAt = {};
    this.clock = new TurnClock(() => { if (this.room.autoPlay()) this.emit(); });
    if (this.guestToken) this.holdSeat();
    this.opened = false;
    this.signal = false;
    this.notice = null;
    this.closed = false;
    this.emit();
    this.open();
  }

  open() {
    const peer = new this.Peer(peerId(this.code), { token: this.peerToken, debug: 0 });
    this.peer = peer;
    peer.on('open', () => {
      if (peer !== this.peer) return;
      this.opened = this.signal = true;
      this.emit();
    });
    peer.on('connection', (conn) => this.accept(conn));
    peer.on('disconnected', () => this.repair(peer));
    peer.on('error', (error) => {
      if (peer !== this.peer || this.closed) return;
      if (error.type === 'browser-incompatible') return this.end('unsupported');
      if (error.type === 'unavailable-id' && !this.opened && !this.resumed) {
        this.code = randomDigits(6);
        peer.destroy();
      }
      this.repair(peer);
    });
  }

  /** 연결 중개 서버와 끊겼을 때 같은 방 번호로 다시 등록한다. 진행 중인 대국에는 영향이 없다. */
  repair(peer = this.peer) {
    if (this.closed || peer !== this.peer || !(peer.disconnected || peer.destroyed)) return;
    this.signal = false;
    this.emit();
    clearTimeout(this.repairTimer);
    this.repairTimer = setTimeout(() => {
      if (this.closed || peer !== this.peer) return;
      if (peer.destroyed) this.open();
      else if (peer.disconnected) peer.reconnect();
    }, this.opened ? 1000 : 2000);
  }

  /** 다른 앱에 다녀오면 중개 연결이 죽은 채 남아 있을 수 있어 새로 맺는다. */
  wake() {
    if (this.closed || this.members.size || !this.opened) return;
    if (!this.peer.disconnected && !this.peer.destroyed) this.peer.disconnect();
    this.repair();
  }

  accept(conn) {
    conn.on('data', (message) => this.receive(conn, message));
    conn.on('close', () => this.drop(conn));
    conn.on('error', () => this.drop(conn));
    setTimeout(() => { if (!this.members.has(conn)) conn.close(); }, CONNECT_MS);
  }

  receive(conn, message) {
    if (this.closed || !message || typeof message !== 'object') return;
    const member = this.members.get(conn);
    if (!member) {
      if (message.t === 'hello') this.admit(conn, message);
      return;
    }
    member.heartbeat.seen();
    if (message.t === 'ping') return send(conn, { t: 'pong' });
    if (message.t === 'sit') {
      if (this.seatOpen()) this.sit(conn);
      return this.emit();
    }
    if (conn !== this.guest) {
      if (message.t === 'bye') this.drop(conn);
      return;
    }
    if (message.t === 'bye') return this.guestLeft();
    if (message.t === 'emote') return this.relayEmote('guest', message.id);
    let changed = false;
    if (message.t === 'move') changed = this.room.play('guest', message.index, message.ply);
    if (message.t === 'rematch') changed = this.room.askRematch('guest');
    if (changed) this.emit();
    else this.sendState(conn);
  }

  /** 자리가 비었으면 참가자로, 아니면 관전자로 들인다. watch는 보던 사람이 다시 온 경우. */
  admit(conn, { v, token, watch, photo }) {
    const reject = (reason) => {
      send(conn, { t: 'reject', reason });
      setTimeout(() => conn.close(), 1000);
    };
    if (v !== PROTOCOL || typeof token !== 'string' || !token || token.length > 64) return reject('version');
    const old = [...this.members].find(([, m]) => m.token === token)?.[0];
    const plays = token === this.guestToken || (!watch && this.seatOpen());
    const watchers = this.members.size - (this.guest ? 1 : 0);
    if (!plays && !old && watchers >= MAX_WATCHERS) return reject('full');
    if (old) {
      this.forget(old);
      if (old === this.guest) this.guest = null;
      old.close();
    }
    const heartbeat = new Heartbeat(() => {}, () => { conn.close(); this.drop(conn); });
    this.members.set(conn, { token, photo: cleanPhoto(photo), heartbeat });
    send(conn, { t: 'face', side: 'host', photo: this.photo });
    if (!plays) send(conn, { t: 'face', side: 'guest', photo: this.guestPhoto });
    if (plays) this.sit(conn);
    this.emit();
  }

  seatOpen() {
    return !this.guest && (!this.guestToken || this.seatReleased);
  }

  sit(conn) {
    clearTimeout(this.holdTimer);
    this.guest = conn;
    this.guestToken = this.members.get(conn).token;
    this.guestPhoto = this.members.get(conn).photo;
    for (const member of this.members.keys()) send(member, { t: 'face', side: 'guest', photo: this.guestPhoto });
    this.seatReleased = false;
    this.notice = null;
    this.room.start();
  }

  /** 잠깐 끊긴 참가자가 돌아올 수 있게 자리를 남겨 두고, 오래 비면 다른 사람에게 연다. */
  holdSeat() {
    this.seatReleased = false;
    clearTimeout(this.holdTimer);
    this.holdTimer = setTimeout(() => {
      this.seatReleased = true;
      this.emit();
    }, SEAT_HOLD_MS);
  }

  forget(conn) {
    this.members.get(conn)?.heartbeat.stop();
    return this.members.delete(conn);
  }

  drop(conn) {
    if (!this.forget(conn) || this.closed) return;
    if (conn === this.guest) {
      this.guest = null;
      if (this.guestToken) this.holdSeat();
    }
    this.emit();
  }

  guestLeft() {
    const conn = this.guest;
    this.guestToken = this.guestPhoto = null;
    this.room.reset();
    this.notice = 'guest-left';
    this.drop(conn);
    conn.close();
  }

  relayEmote(from, id) {
    const now = Date.now();
    if (!this.guest || !Number.isInteger(id) || !EMOTES[id]) return;
    if (now - (this.emotedAt[from] ?? -Infinity) < EMOTE_GAP_MS) return;
    this.emotedAt[from] = now;
    for (const conn of this.members.keys()) send(conn, { t: 'emote', from, id });
    this.onEmote({ from, id });
  }

  emote(id) {
    this.relayEmote('host', id);
  }

  play(index, ply) {
    if (this.guest && this.room.play('host', index, ply)) this.emit();
  }

  rematch() {
    if (this.room.askRematch('host')) this.emit();
  }

  leave() {
    for (const conn of this.members.keys()) send(conn, { t: 'bye' });
    this.end('left');
  }

  end(reason) {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.repairTimer);
    clearTimeout(this.holdTimer);
    this.clock.stop();
    for (const { heartbeat } of this.members.values()) heartbeat.stop();
    const peer = this.peer;
    setTimeout(() => peer.destroy(), 300); // 마지막 인사가 나갈 시간을 준다.
    this.onChange({ phase: 'closed', reason });
  }

  /** 모두가 함께 보는 내용 */
  shared() {
    return {
      room: this.room.snapshot(),
      clock: this.clock.snapshot(),
      online: Boolean(this.guest),
      seatOpen: this.seatOpen(),
      watchers: this.members.size - (this.guest ? 1 : 0),
    };
  }

  sendState(conn, shared = this.shared()) {
    send(conn, { t: 'state', you: conn === this.guest ? 'guest' : 'watch', ...shared });
  }

  emit() {
    if (this.closed) return;
    const { started, round, game } = this.room;
    this.clock.sync(`${round}:${game.ply}`, started && !game.over && Boolean(this.guest));
    const shared = this.shared();
    for (const conn of this.members.keys()) this.sendState(conn, shared);
    this.onChange({
      role: 'host',
      phase: started ? 'playing' : this.opened ? 'waiting' : 'opening',
      code: this.code,
      signal: this.signal,
      notice: this.notice,
      me: shared.room.hostColor,
      faces: { host: this.photo, guest: this.guestPhoto },
      ...shared,
    });
  }

  save() {
    const { code, peerToken, guestToken } = this;
    return { role: 'host', code, peerToken, guestToken, room: this.room.snapshot() };
  }
}

export class GuestSession {
  constructor({ Peer, code, saved, photo = null, onChange, onEmote = () => {} }) {
    this.Peer = Peer;
    this.onChange = onChange;
    this.onEmote = onEmote;
    this.code = saved?.code ?? code;
    this.token = saved?.token ?? randomToken();
    this.role = saved?.role ?? 'guest';
    this.photo = photo;
    this.faces = {};
    this.state = null;
    this.live = false;
    this.failures = 0;
    this.closed = false;
    this.emit();
    this.connect();
  }

  connect() {
    if (this.closed) return;
    this.teardown();
    const peer = new this.Peer({ debug: 0 });
    this.peer = peer;
    const current = () => peer === this.peer && !this.closed;
    this.connectTimer = setTimeout(() => { if (current()) this.retry(); }, CONNECT_MS);
    peer.on('open', () => {
      if (!current() || this.conn) return;
      const conn = peer.connect(peerId(this.code), { reliable: true, serialization: 'json' });
      this.conn = conn;
      conn.on('open', () => send(conn, {
        t: 'hello', v: PROTOCOL, token: this.token, watch: this.role === 'watch', photo: this.photo,
      }));
      conn.on('data', (message) => { if (current()) this.receive(message); });
      conn.on('close', () => { if (current()) this.retry(); });
      conn.on('error', () => { if (current()) this.retry(); });
    });
    peer.on('error', (error) => {
      if (!current()) return;
      if (error.type === 'browser-incompatible') return this.end('unsupported');
      // 대국 중에는 중개 서버가 끊겨도 두 폰의 직접 연결은 살아 있다.
      if (!this.live) this.retry();
    });
  }

  retry() {
    this.live = false;
    this.failures++;
    this.teardown();
    this.emit();
    this.retryTimer = setTimeout(() => this.connect(), RETRY_MS);
  }

  teardown() {
    clearTimeout(this.connectTimer);
    clearTimeout(this.retryTimer);
    this.heartbeat?.stop();
    const peer = this.peer;
    this.peer = this.conn = null;
    peer?.destroy();
  }

  receive(message) {
    if (!message || typeof message !== 'object') return;
    this.heartbeat?.seen();
    if (message.t === 'reject') return this.end(message.reason === 'full' ? 'full' : 'version');
    if (message.t === 'bye') return this.end('host-left');
    if (message.t === 'emote') {
      if (EMOTES[message.id]) this.onEmote({ from: message.from, id: message.id });
      return;
    }
    if (message.t === 'face') {
      if (message.side === 'host' || message.side === 'guest') this.faces[message.side] = cleanPhoto(message.photo);
      return;
    }
    if (message.t !== 'state') return;
    if (!this.live) {
      clearTimeout(this.connectTimer);
      this.live = true;
      this.failures = 0;
      this.heartbeat = new Heartbeat(() => send(this.conn, { t: 'ping' }), () => this.retry());
    }
    this.role = message.you;
    this.state = message;
    this.emit();
  }

  wake() {
    if (!this.closed && !this.live) this.connect();
  }

  play(index, ply) {
    if (this.live) send(this.conn, { t: 'move', index, ply });
  }

  rematch() {
    if (this.live) send(this.conn, { t: 'rematch' });
  }

  emote(id) {
    if (this.live) send(this.conn, { t: 'emote', id });
  }

  /** 관전하다가 빈자리에 앉는다. */
  sit() {
    if (this.live) send(this.conn, { t: 'sit' });
  }

  leave() {
    send(this.conn, { t: 'bye' });
    this.end('left');
  }

  end(reason) {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.connectTimer);
    clearTimeout(this.retryTimer);
    this.heartbeat?.stop();
    const peer = this.peer;
    setTimeout(() => peer?.destroy(), 300);
    this.onChange({ phase: 'closed', reason });
  }

  emit() {
    if (this.closed) return;
    const { room, clock, online, seatOpen, watchers } = this.state ?? {};
    this.onChange({
      role: this.role,
      phase: !room ? 'joining' : room.started ? 'playing' : 'waiting',
      code: this.code,
      live: this.live, // 방장과 이어져 있는지
      online: this.live && online, // 두 대국자가 모두 있는지
      failures: this.failures,
      me: !room ? null : this.role === 'guest' ? opponent(room.hostColor) : room.hostColor,
      room,
      clock: clock && { ...clock, running: clock.running && this.live },
      faces: this.faces,
      seatOpen: this.live && seatOpen,
      watchers,
    });
  }

  save() {
    return { role: this.role, code: this.code, token: this.token };
  }
}
