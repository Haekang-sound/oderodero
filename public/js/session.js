// 두 폰 사이의 연결. HostSession은 방을 열고 판정하며, GuestSession은 요청만 보낸다.
import { Room } from './room.js';
import { opponent } from './othello.js';

const PROTOCOL = 1;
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
  constructor({ Peer, saved, onChange }) {
    this.Peer = Peer;
    this.onChange = onChange;
    this.resumed = Boolean(saved);
    this.code = saved?.code ?? randomDigits(6);
    this.peerToken = saved?.peerToken ?? randomToken();
    this.guestToken = saved?.guestToken ?? null;
    this.room = new Room(saved?.room);
    this.guest = null;
    this.opened = false;
    this.signal = false;
    this.notice = null;
    this.closed = false;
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
    if (this.closed || this.guest || !this.opened) return;
    if (!this.peer.disconnected && !this.peer.destroyed) this.peer.disconnect();
    this.repair();
  }

  accept(conn) {
    conn.on('data', (message) => this.receive(conn, message));
    conn.on('close', () => this.drop(conn));
    conn.on('error', () => this.drop(conn));
    setTimeout(() => { if (conn !== this.guest) conn.close(); }, CONNECT_MS);
  }

  receive(conn, message) {
    if (this.closed || !message || typeof message !== 'object') return;
    if (conn !== this.guest) {
      if (message.t === 'hello') this.seat(conn, message);
      return;
    }
    this.heartbeat.seen();
    if (message.t === 'ping') return send(conn, { t: 'pong' });
    if (message.t === 'bye') return this.guestLeft();
    let changed = false;
    if (message.t === 'move') changed = this.room.play('guest', message.index, message.ply);
    if (message.t === 'rematch') changed = this.room.askRematch('guest');
    if (changed) this.emit();
    else this.sendState();
  }

  seat(conn, { v, token }) {
    const reject = (reason) => {
      send(conn, { t: 'reject', reason });
      setTimeout(() => conn.close(), 1000);
    };
    if (v !== PROTOCOL) return reject('version');
    if (typeof token !== 'string' || !token || token.length > 64) return reject('version');
    if (this.guest && token !== this.guestToken) return reject('full');
    const old = this.guest;
    this.guest = conn;
    this.guestToken = token;
    this.notice = null;
    old?.close();
    this.heartbeat?.stop();
    this.heartbeat = new Heartbeat(() => {}, () => { conn.close(); this.drop(conn); });
    this.room.start();
    this.emit();
  }

  drop(conn) {
    if (conn !== this.guest) return;
    this.guest = null;
    this.heartbeat.stop();
    if (!this.closed) this.emit();
  }

  guestLeft() {
    const conn = this.guest;
    this.guestToken = null;
    this.room.reset();
    this.notice = 'guest-left';
    this.drop(conn);
    conn.close();
  }

  play(index, ply) {
    if (this.guest && this.room.play('host', index, ply)) this.emit();
  }

  rematch() {
    if (this.room.askRematch('host')) this.emit();
  }

  leave() {
    send(this.guest, { t: 'bye' });
    this.end('left');
  }

  end(reason) {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.repairTimer);
    this.heartbeat?.stop();
    const peer = this.peer;
    setTimeout(() => peer.destroy(), 300); // 마지막 인사가 나갈 시간을 준다.
    this.onChange({ phase: 'closed', reason });
  }

  sendState() {
    send(this.guest, { t: 'state', room: this.room.snapshot() });
  }

  emit() {
    if (this.closed) return;
    this.sendState();
    const room = this.room.snapshot();
    this.onChange({
      role: 'host',
      phase: room.started ? 'playing' : this.opened ? 'waiting' : 'opening',
      code: this.code,
      online: Boolean(this.guest),
      signal: this.signal,
      notice: this.notice,
      me: room.hostColor,
      room,
    });
  }

  save() {
    const { code, peerToken, guestToken } = this;
    return { role: 'host', code, peerToken, guestToken, room: this.room.snapshot() };
  }
}

export class GuestSession {
  constructor({ Peer, code, saved, onChange }) {
    this.Peer = Peer;
    this.onChange = onChange;
    this.code = saved?.code ?? code;
    this.token = saved?.token ?? randomToken();
    this.room = null;
    this.live = false;
    this.failures = 0;
    this.closed = false;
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
      conn.on('open', () => send(conn, { t: 'hello', v: PROTOCOL, token: this.token }));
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
    if (message.t !== 'state') return;
    if (!this.live) {
      clearTimeout(this.connectTimer);
      this.live = true;
      this.failures = 0;
      this.heartbeat = new Heartbeat(() => send(this.conn, { t: 'ping' }), () => this.retry());
    }
    this.room = message.room;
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
    this.onChange({
      role: 'guest',
      phase: this.room ? 'playing' : 'joining',
      code: this.code,
      online: this.live,
      signal: true,
      failures: this.failures,
      me: this.room ? opponent(this.room.hostColor) : null,
      room: this.room,
    });
  }

  save() {
    return { role: 'guest', code: this.code, token: this.token };
  }
}
