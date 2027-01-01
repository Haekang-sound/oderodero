import { HostSession, GuestSession } from './session.js';
import { legalMoves, count, winner, opponent, BLACK } from './othello.js';

const $ = (id) => document.getElementById(id);
const SAVE_KEY = 'oderodero-session';
const REASONS = {
  'host-left': '방장이 방을 닫았어요.',
  full: '이미 두 사람이 두고 있는 방이에요. 방 번호를 확인해 주세요.',
  version: '두 사람의 앱 버전이 달라요. 둘 다 새로고침한 뒤 다시 들어와 주세요.',
  unsupported: '이 브라우저에서는 연결할 수 없어요. Safari나 Chrome에서 열어 주세요.',
};

let session = null;
let view = null;
let pendingPly = null; // 방장의 확인을 기다리는 수
let shown = null; // 마지막으로 그린 대국
let wakeLock = null;

const cells = Array.from({ length: 64 }, (_, i) => {
  const cell = document.createElement('button');
  cell.type = 'button';
  cell.className = 'cell';
  cell.addEventListener('click', () => play(i));
  $('board').append(cell);
  return cell;
});
const cellName = (i) => `${'abcdefgh'[i & 7]}${(i >> 3) + 1}`;
const spaced = (code) => `${code.slice(0, 3)} ${code.slice(3)}`;
const colorName = (color) => (color === BLACK ? '흑' : '백');

// ---- 방 드나들기 ----

function start(Session, options) {
  $('home-notice').hidden = true;
  pendingPly = shown = null;
  session = new Session({ Peer: window.Peer, onChange: update, ...options });
  if (session.closed) return;
  save();
}

function save() {
  sessionStorage.setItem(SAVE_KEY, JSON.stringify(session.save()));
}

function update(next) {
  if (next.phase === 'closed') {
    session = view = null;
    sessionStorage.removeItem(SAVE_KEY);
    history.replaceState(null, '', location.pathname);
    wakeLock?.release?.();
    wakeLock = null;
    if ($('confirm').open) $('confirm').close('stay');
    show('home');
    $('home-notice').textContent = REASONS[next.reason] ?? '';
    $('home-notice').hidden = !REASONS[next.reason];
    return;
  }
  view = next;
  if (session) save();
  if (view.phase === 'playing') drawGame();
  else drawWait();
}

function show(id) {
  for (const name of ['home', 'wait', 'game']) $(name).hidden = name !== id;
}

$('create').addEventListener('click', () => start(HostSession));
$('join-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const code = $('code').value.replace(/\D/g, '');
  if (code.length !== 6) {
    $('home-notice').textContent = '방 번호는 숫자 6자리예요.';
    $('home-notice').hidden = false;
    $('code').focus();
    return;
  }
  start(GuestSession, { code });
});
$('wait-leave').addEventListener('click', () => session?.leave());
$('game-leave').addEventListener('click', () => {
  if (view.room.game.over) return session.leave();
  $('confirm-text').textContent = view.role === 'host'
    ? '지금 나가면 방이 닫히고 이 판은 사라져요.'
    : '지금 나가면 이 판은 사라져요.';
  $('confirm').returnValue = '';
  $('confirm').showModal();
});
$('confirm').addEventListener('close', () => {
  if ($('confirm').returnValue === 'leave') session?.leave();
});
$('rematch').addEventListener('click', () => session?.rematch());

$('share').addEventListener('click', async () => {
  const url = `${location.origin}${location.pathname}?room=${view.code}`;
  const text = `오데로데로 한 판 해요. 방 번호 ${spaced(view.code)}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: '오데로데로', text, url });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  let copied = false;
  try {
    await navigator.clipboard.writeText(`${text}\n${url}`);
    copied = true;
  } catch { /* 보안 연결이 아니면 복사할 수 없다. */ }
  $('share').textContent = copied ? '링크를 복사했어요' : '복사할 수 없어요. 번호를 알려 주세요';
  setTimeout(() => { $('share').textContent = '초대 링크 보내기'; }, 2500);
});

// ---- 기다리는 화면 ----

function drawWait() {
  show('wait');
  const host = view.role === 'host';
  $('share').hidden = !host || view.phase === 'opening';
  $('wait-code').textContent = host && view.phase === 'opening' ? '··· ···' : spaced(view.code);
  if (host) {
    $('wait-label').textContent = view.phase === 'opening' ? '방을 여는 중' : '방 번호';
    $('wait-help').textContent = !view.signal && view.phase !== 'opening'
      ? '인터넷 연결이 끊겨 다시 잇고 있어요.'
      : view.notice === 'guest-left'
        ? '상대가 나갔어요. 같은 번호로 다시 들어올 수 있어요.'
        : '상대가 들어오면 바로 시작해요.\n이 화면을 켜 둔 채 기다려 주세요.';
  } else {
    $('wait-label').textContent = '방을 찾는 중';
    $('wait-help').textContent = view.failures > 0
      ? '아직 방에 닿지 않아요. 번호가 맞는지, 방장이 게임 화면을 켜 두었는지 확인해 주세요. 계속 찾고 있어요.'
      : '잠시만 기다려 주세요.';
  }
}

// ---- 대국 화면 ----

function play(index) {
  if (!canPlay() || !legalMoves(view.room.game.board, view.me).includes(index)) return;
  const { ply } = view.room.game;
  pendingPly = ply;
  session.play(index, ply);
}

function canPlay() {
  const { game } = view.room;
  return view.online && !game.over && game.turn === view.me && pendingPly !== game.ply;
}

function drawGame() {
  show('game');
  keepAwake();
  const { game, round, wins, rematch } = view.room;
  const { me } = view;
  if (!view.online) pendingPly = null;

  const fresh = !shown || shown.round !== round || game.ply < shown.ply || game.ply > shown.ply + 1;
  $('board').classList.toggle('still', fresh);
  const moves = new Set(canPlay() ? legalMoves(game.board, me) : []);
  cells.forEach((cell, i) => drawCell(cell, i, game, moves.has(i), fresh));
  shown = { round, ply: game.ply };

  const score = count(game.board);
  drawPlayer($('player-me'), me, score, game, view.role, wins);
  drawPlayer($('player-them'), opponent(me), score, game, view.role === 'host' ? 'guest' : 'host', wins);

  const mine = rematch[view.role];
  const theirs = rematch[view.role === 'host' ? 'guest' : 'host'];
  $('rematch').hidden = !game.over;
  $('rematch').disabled = mine || !view.online;
  $('rematch').textContent = mine ? '상대 기다리는 중' : '한 판 더';
  $('status').textContent = statusText(game, me, theirs && !mine);
}

function drawCell(cell, i, game, can, fresh) {
  const color = game.board[i];
  let disc = cell.firstChild;
  if (!color) disc?.remove();
  else {
    if (!disc) {
      disc = document.createElement('span');
      disc.innerHTML = '<span class="face b"></span><span class="face w"></span>';
      cell.append(disc);
    }
    const from = game.last ?? i;
    const distance = Math.max(Math.abs((from >> 3) - (i >> 3)), Math.abs((from & 7) - (i & 7)));
    disc.style.setProperty('--delay', `${distance * 60}ms`);
    disc.className = `disc ${color === BLACK ? 'black' : 'white'}${i === game.last && !fresh ? ' placed' : ''}`;
  }
  cell.classList.toggle('can', can);
  cell.classList.toggle('last', i === game.last);
  cell.tabIndex = can ? 0 : -1;
  const what = color ? `${colorName(color)}돌` : can ? '둘 수 있음' : '빈칸';
  cell.setAttribute('aria-label', `${cellName(i)} ${what}`);
  cell.setAttribute('aria-disabled', String(!can));
}

function drawPlayer(el, color, score, game, side, wins) {
  const name = color === BLACK ? 'black' : 'white';
  el.classList.toggle('turn', !game.over && game.turn === color);
  el.querySelector('.chip').className = `chip ${name}`;
  el.querySelector('small').textContent = wins[side] ? `${colorName(color)} · ${wins[side]}승` : colorName(color);
  el.querySelector('.score').textContent = score[name];
}

function statusText(game, me, wantsRematch) {
  if (!view.online) return '상대와 연결이 끊겼어요. 다시 잇는 중이에요.';
  if (game.over) {
    if (wantsRematch) return '상대가 한 판 더 하자고 해요.';
    const won = winner(game.board);
    return !won ? '비겼어요.' : won === me ? '이겼어요!' : '졌어요.';
  }
  if (game.turn === me) return game.passed ? '상대가 둘 곳이 없어 한 번 더 두세요.' : '내 차례예요.';
  return game.passed ? '둘 곳이 없어 상대가 한 번 더 둬요.' : '상대 차례예요.';
}

// ---- 폰 상태 ----

async function keepAwake() {
  if (wakeLock || !navigator.wakeLock || document.hidden) return;
  wakeLock = 'asking';
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (!session) return void lock.release();
    wakeLock = lock;
    lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
  } catch {
    wakeLock = null;
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden || !session) return;
  session.wake();
  keepAwake();
});

// 새로고침하거나 앱을 다시 열면 하던 방으로, 초대 링크로 왔으면 그 방으로 간다.
const invited = new URLSearchParams(location.search).get('room')?.replace(/\D/g, '');
let saved = null;
try { saved = JSON.parse(sessionStorage.getItem(SAVE_KEY)); } catch { /* 깨진 기록은 버린다. */ }
if (saved && (!invited || invited === saved.code)) start(saved.role === 'host' ? HostSession : GuestSession, { saved });
else if (invited?.length === 6) start(GuestSession, { code: invited });
