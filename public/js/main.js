import { HostSession, GuestSession } from './session.js';
import { SoloSession } from './solo.js';
import { legalMoves, count, winner, opponent, BLACK } from './othello.js';
import { LEVELS } from './ai.js';
import { EMOTES, EMOTE_GAP_MS, EMOTE_MS } from './emotes.js';
import { drawReaction, actReaction } from './reactions.js';
import { sound } from './sound.js';
import { loadPhoto, savePhoto, shrinkPhoto } from './profile.js';

const $ = (id) => document.getElementById(id);
const SAVE_KEY = 'oderodero-session';
const SESSIONS = { host: HostSession, guest: GuestSession, watch: GuestSession, solo: SoloSession };
const REASONS = {
  'host-left': '방장이 방을 닫았어요.',
  full: '관전석까지 가득 찬 방이에요.',
  version: '서로 앱 버전이 달라요. 모두 새로고침한 뒤 다시 들어와 주세요.',
  unsupported: '이 브라우저에서는 연결할 수 없어요. Safari나 Chrome에서 열어 주세요.',
};
const STEP_MS = 75; // 한 칸 멀어질 때마다 늦게 뒤집힌다.
const FLIP_MS = 420;

let session = null;
let view = null;
let clockAt = 0; // 시계 값을 받은 시각
let pending = null; // 방장의 확인을 기다리는 수 { index, ply }
let shown = null; // 마지막으로 그린 대국
let wakeLock = null;
let photo = loadPhoto();

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const animate = (el, frames, options) => (calm.matches ? null : el.animate(frames, options));
const buzz = (pattern) => navigator.userActivation?.hasBeenActive && navigator.vibrate?.(pattern);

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

function start(role, options) {
  $('home-notice').hidden = true;
  pending = shown = null;
  session = new SESSIONS[role]({ Peer: window.Peer, photo, onChange: update, onEmote: showEmote, ...options });
  if (!session.closed) save();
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
  clockAt = performance.now();
  if (session) save();
  if (view.phase === 'playing') drawGame();
  else drawWait();
}

function show(id) {
  const entering = $(id).hidden;
  for (const name of ['home', 'wait', 'game']) $(name).hidden = name !== id;
  if (!entering) return;
  $('stage').replaceChildren();
  // 새 화면의 조각들이 아래에서 차례로 튀어 올라온다.
  [...$(id).children].forEach((el, i) => animate(el, [
    { opacity: 0, translate: '0 36px' }, { opacity: 1, translate: '0 -5px', offset: 0.7 }, { opacity: 1, translate: '0 0' },
  ], { duration: 380, delay: i * 55, easing: 'ease-out', fill: 'backwards' }));
}

/** 첫 화면의 돌이 심심하면 하나씩 뒤집힌다. */
setInterval(() => {
  if ($('home').hidden || document.hidden || calm.matches) return;
  const discs = document.querySelectorAll('.opening .disc');
  const disc = discs[Math.floor(Math.random() * discs.length)];
  disc.classList.toggle('black');
  disc.classList.toggle('white');
  hop(disc, 0);
}, 1800);

$('create').addEventListener('click', () => start('host'));
for (const button of document.querySelectorAll('[data-level]')) {
  button.addEventListener('click', () => start('solo', { level: button.dataset.level }));
}
$('join-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const code = $('code').value.replace(/\D/g, '');
  if (code.length !== 6) {
    $('home-notice').textContent = '방 번호는 숫자 6자리예요.';
    $('home-notice').hidden = false;
    $('code').focus();
    return;
  }
  start('guest', { code });
});
$('wait-leave').addEventListener('click', () => session?.leave());
$('game-leave').addEventListener('click', () => {
  if (view.role === 'watch' || view.room.game.over) return session.leave();
  $('confirm-text').textContent = view.role === 'host' && !view.solo
    ? '지금 나가면 방이 닫히고 이 판은 사라져요.'
    : '지금 나가면 이 판은 사라져요.';
  $('confirm').returnValue = '';
  $('confirm').showModal();
});
$('confirm').addEventListener('close', () => {
  if ($('confirm').returnValue === 'leave') session?.leave();
});
$('rematch').addEventListener('click', () => session?.rematch());
for (const id of ['wait-sit', 'game-sit']) $(id).addEventListener('click', () => session?.sit());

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
  const opening = view.phase === 'opening';
  $('share').hidden = !host || opening;
  $('wait-sit').hidden = !(view.role === 'watch' && view.seatOpen);
  $('wait-code').textContent = opening ? '··· ···' : spaced(view.code);
  const [label, help] = host ? hostWaitText(opening) : guestWaitText();
  $('wait-label').textContent = label;
  $('wait-help').textContent = help;
}

function hostWaitText(opening) {
  if (opening) return ['방을 여는 중', '잠시만 기다려 주세요.'];
  if (!view.signal) return ['방 번호', '인터넷 연결이 끊겨 다시 잇고 있어요.'];
  const watching = view.watchers ? `\n지금 ${view.watchers}명이 관전하고 있어요.` : '';
  if (view.notice === 'guest-left') return ['방 번호', `상대가 나갔어요. 같은 번호로 다시 들어올 수 있어요.${watching}`];
  return ['방 번호', `상대가 들어오면 바로 시작해요.\n이 화면을 켜 둔 채 기다려 주세요.${watching}`];
}

function guestWaitText() {
  if (view.phase === 'waiting' && view.live) return ['관전 중', '참가자가 나갔어요. 자리에 앉아 직접 둘 수 있어요.'];
  return ['방을 찾는 중', view.failures > 0
    ? '아직 방에 닿지 않아요. 번호가 맞는지, 방장이 게임 화면을 켜 두었는지 확인해 주세요. 계속 찾고 있어요.'
    : '잠시만 기다려 주세요.'];
}

// ---- 대국 화면 ----

function play(index) {
  if (!canPlay()) return;
  const { board, ply } = view.room.game;
  if (!legalMoves(board, view.me).includes(index)) {
    if (!board[index]) animate(cells[index], { translate: ['0', '-4px', '4px', '-2px', '0'] }, { duration: 220 });
    return;
  }
  // 상대 폰의 답을 기다리지 않고 손끝에서 바로 반응한다.
  pending = { index, ply };
  sound.place();
  buzz(14);
  cells[index].classList.add('ghost');
  session.play(index, ply);
}

function canPlay() {
  const { game } = view.room;
  return view.role !== 'watch' && view.online && !game.over && game.turn === view.me && pending?.ply !== game.ply;
}

function drawGame() {
  show('game');
  keepAwake();
  const { game, round, rematch } = view.room;
  const { me, role, solo } = view;
  if (!view.online) pending = null;

  const fresh = !shown || shown.round !== round || game.ply < shown.ply || game.ply > shown.ply + 1;
  const moved = !fresh && game.ply > shown.ply;
  $('board').classList.toggle('still', fresh);
  $('board').dataset.me = me === BLACK ? 'black' : 'white';
  const moves = new Set(canPlay() ? legalMoves(game.board, me) : []);
  const before = shown?.board;
  cells.forEach((cell, i) => drawCell(cell, i, game, moves.has(i)));
  if (moved) react(before, game);
  else if (fresh && !game.ply) deal();
  if (moved && game.over) finish();
  shown = { round, ply: game.ply, board: game.board };

  const score = count(game.board);
  drawPlayer('me', me, score, moved);
  drawPlayer('them', opponent(me), score, moved);

  const other = role === 'guest' ? 'host' : 'guest';
  const asked = rematch[role];
  const canEmote = !solo && role !== 'watch';
  $('room-info').textContent = solo ? `AI ${LEVELS[view.level]}`
    : `방 ${spaced(view.code)}${view.watchers ? ` · 관전 ${view.watchers}` : ''}`;
  $('rematch').hidden = !game.over || role === 'watch';
  $('rematch').disabled = asked || !view.online;
  $('rematch').textContent = asked ? '기다리는 중' : '한 판 더';
  $('game-sit').hidden = !(role === 'watch' && view.seatOpen);
  $('emote-open').hidden = !canEmote;
  $('emote-open').disabled = !view.online;
  if (!canEmote || !view.online) toggleEmotes(false);
  const status = statusText(rematch[other] && !asked);
  if ($('status').textContent !== status) {
    $('status').textContent = status;
    if (game.over) animate($('status'), { scale: [0.6, 1.15, 0.96, 1] }, { duration: 450, easing: 'ease-out' });
  }
  drawClock();
}

function drawCell(cell, i, game, can) {
  const color = game.board[i];
  let disc = cell.firstChild;
  if (!color) disc?.remove();
  else {
    if (!disc) {
      disc = document.createElement('span');
      disc.innerHTML = '<span class="face b"></span><span class="face w"></span>';
      cell.append(disc);
    }
    disc.style.setProperty('--delay', `${distance(game.last ?? i, i) * STEP_MS}ms`);
    disc.className = `disc ${color === BLACK ? 'black' : 'white'}`;
  }
  cell.classList.toggle('can', can);
  cell.classList.toggle('last', i === game.last);
  cell.classList.toggle('ghost', i === pending?.index && game.ply === pending.ply);
  cell.tabIndex = can ? 0 : -1;
  const what = color ? `${colorName(color)}돌` : can ? '둘 수 있음' : '빈칸';
  cell.setAttribute('aria-label', `${cellName(i)} ${what}`);
  cell.setAttribute('aria-disabled', String(!can));
}

const distance = (a, b) => Math.max(Math.abs((a >> 3) - (b >> 3)), Math.abs((a & 7) - (b & 7)));

/** 놓인 돌은 탁 눌리고, 뒤집힌 돌은 가까운 것부터 튀어 오르며 소리를 낸다. */
function react(before, game) {
  const mine = pending?.index === game.last && pending.ply === game.ply - 1;
  if (!mine) {
    sound.place();
    buzz(10);
  }
  animate(cells[game.last].firstChild, { scale: mine ? [0.8, 1.12, 0.97, 1] : [1.7, 0.86, 1.06, 1] },
    { duration: 300, easing: 'ease-out' });
  animate($('board'), { scale: [1, 0.985, 1.004, 1] }, { duration: 260, easing: 'ease-out' });

  const steps = new Set();
  game.board.forEach((color, i) => {
    if (!before[i] || before[i] === color) return;
    const step = distance(game.last, i);
    steps.add(step);
    hop(cells[i].firstChild, step * STEP_MS);
  });
  for (const step of steps) sound.flip((step * STEP_MS + FLIP_MS * 0.75) / 1000, step);
}

/** 뒤집히면서 살짝 떠올랐다 떨어진다. */
function hop(disc, delay) {
  animate(disc, [
    { scale: 1 }, { scale: 1.32, offset: 0.45 }, { scale: 0.9, offset: 0.8 }, { scale: 1 },
  ], { duration: FLIP_MS + 120, delay, easing: 'ease-in-out' });
}

/** 새 판이 시작되면 가운데 네 돌이 하나씩 떨어진다. */
function deal() {
  [27, 28, 36, 35].forEach((i, n) => {
    const delay = 320 + n * 130;
    animate(cells[i].firstChild, [
      { opacity: 0, scale: 2.4 }, { opacity: 1, scale: 0.85, offset: 0.6 }, { scale: 1.08, offset: 0.8 }, { scale: 1 },
    ], { duration: 340, delay, easing: 'ease-in', fill: 'backwards' });
    if (!calm.matches) sound.place((delay + 200) / 1000);
  });
}

/** 판이 끝나면 돌이 물결치고, 이긴 화면에는 돌이 쏟아진다. */
function finish() {
  const won = winner(view.room.game.board);
  const wait = 950; // 마지막 수가 다 뒤집힌 뒤
  cells.forEach((cell, i) => cell.firstChild && animate(cell.firstChild, [
    { translate: '0 0' }, { translate: '0 -22%' }, { translate: '0 4%' }, { translate: '0 0' },
  ], { duration: 360, delay: wait + ((i >> 3) + (i & 7)) * 40, easing: 'ease-in-out' }));
  if (calm.matches || !won || (view.role !== 'watch' && won !== view.me)) return;
  const shower = document.createElement('div');
  shower.className = 'shower';
  shower.setAttribute('aria-hidden', 'true');
  document.body.append(shower);
  for (let n = 0; n < 34; n++) {
    const piece = document.createElement('i');
    piece.className = `chip ${n % 2 ? 'black' : 'white'}`;
    piece.style.left = `${Math.random() * 100}%`;
    shower.append(piece);
    const size = 0.4 + Math.random() * 0.6;
    const drift = Math.random() * 120 - 60;
    piece.animate([
      { transform: `translate(0, -60px) scale(${size}) rotateX(0deg)` },
      { transform: `translate(${drift}px, calc(100vh + 60px)) scale(${size}) rotateX(${900 + Math.random() * 900}deg)` },
    ], { duration: 1500 + Math.random() * 1300, delay: wait + Math.random() * 900, easing: 'cubic-bezier(.3, .1, .7, 1)', fill: 'both' });
  }
  setTimeout(() => shower.remove(), 5200);
}

function drawPlayer(where, color, score, moved) {
  const el = $(`player-${where}`);
  const { game, wins } = view.room;
  const name = color === BLACK ? 'black' : 'white';
  const side = (where === 'me') === (view.role === 'guest') ? 'guest' : 'host';
  el.classList.toggle('turn', !game.over && game.turn === color);
  drawFace(el.querySelector('.chip'), view.faces[side], where === 'them' && view.solo);
  el.querySelector('.chip').className = `chip ${name}`;
  el.querySelector('b').textContent = nameOf(where);
  el.querySelector('small').textContent = wins[side] ? `${colorName(color)} · ${wins[side]}승` : colorName(color);
  const output = el.querySelector('.score');
  if (moved && output.textContent !== String(score[name])) {
    animate(output, { scale: [1, 1.35, 0.95, 1] }, { duration: 380, delay: 120, easing: 'ease-out' });
  }
  output.textContent = score[name];
}

function nameOf(where) {
  if (view.role === 'watch') return where === 'me' ? '방장' : '참가자';
  return where === 'me' ? '나' : view.solo ? 'AI' : '상대';
}

function statusText(wantsRematch) {
  const { game, autoPly } = view.room;
  const { me, role, solo } = view;
  if (role !== 'host' && !view.live) return '방장과 연결이 끊겼어요. 다시 잇는 중이에요.';
  if (!view.online) {
    if (view.seatOpen && role === 'watch') return '참가자 자리가 비었어요.';
    return role === 'watch' ? '참가자가 끊겨 기다리는 중이에요.' : '상대와 연결이 끊겨 기다리는 중이에요.';
  }
  const won = winner(game.board);
  if (role === 'watch') {
    if (game.over) return !won ? '비겼어요.' : `${nameOf(won === me ? 'me' : 'them')} 승리!`;
    return `${nameOf(game.turn === me ? 'me' : 'them')} 차례예요.`;
  }
  if (game.over) {
    if (wantsRematch) return '상대가 한 판 더 하자고 해요.';
    return !won ? '비겼어요.' : won === me ? '이겼어요!' : '졌어요.';
  }
  const auto = game.ply && autoPly === game.ply ? '시간이 다 돼 자동으로 뒀어요. ' : '';
  const them = solo ? 'AI가' : '상대가';
  if (game.turn === me) return auto + (game.passed ? `${them} 둘 곳이 없어 한 번 더 두세요.` : '내 차례예요.');
  if (game.passed) return `${auto}둘 곳이 없어 ${them} 한 번 더 둬요.`;
  return auto + (solo ? 'AI가 생각하고 있어요.' : '상대 차례예요.');
}

/** 방장이 보내 준 남은 시간에서 그 뒤로 흐른 만큼을 빼서 보여 준다. */
function drawClock() {
  if (view?.phase !== 'playing') return;
  const { left, running, total } = view.clock;
  const now = Math.max(0, running ? left - (performance.now() - clockAt) : left);
  for (const where of ['me', 'them']) {
    const el = $(`player-${where}`);
    const turn = el.classList.contains('turn');
    el.querySelector('.time').textContent = turn ? `${Math.ceil(now / 1000)}초` : '';
    el.style.setProperty('--left', turn ? now / total : 1);
    el.classList.toggle('hurry', turn && running && now <= 5000);
  }
}
setInterval(drawClock, 200);

// ---- 리액션 ----

let restUntil = 0;
const sideColor = (side) => ((side === 'host') === (view.room.hostColor === BLACK) ? 'black' : 'white');

function toggleEmotes(open) {
  if ($('emotes').hidden === !open) return;
  $('emotes').hidden = !open;
  $('emote-open').setAttribute('aria-expanded', String(open));
  if (!open) return;
  $('emotes').replaceChildren(...EMOTES.map((text, id) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'emote';
    button.setAttribute('aria-label', text);
    button.append(drawReaction(id, sideColor(view.role)));
    button.addEventListener('click', () => {
      session?.emote(id);
      restUntil = performance.now() + EMOTE_GAP_MS;
      $('emote-open').classList.add('resting');
      setTimeout(() => $('emote-open').classList.remove('resting'), EMOTE_GAP_MS);
      toggleEmotes(false);
    });
    animate(button, { scale: [0, 1.25, 0.92, 1] }, { duration: 320, delay: id * 28, easing: 'ease-out', fill: 'backwards' });
    return button;
  }));
}
$('emote-open').addEventListener('click', () => {
  if (performance.now() >= restUntil) toggleEmotes($('emotes').hidden);
});
addEventListener('pointerdown', (event) => {
  if (!event.target.closest('#emotes, #emote-open')) toggleEmotes(false);
});

/** 보낸 사람 쪽에서 판 가운데로 날아와 한 번 연기하고 사라진다. */
function showEmote({ from, id }) {
  if (view?.phase !== 'playing') return;
  const mine = (from === 'guest') === (view.role === 'guest');
  const stage = $('stage');
  const board = $('board').getBoundingClientRect();
  stage.style.left = `${board.left + board.width / 2}px`;
  stage.style.top = `${board.top + board.height / 2}px`;
  stage.querySelector(`[data-from="${from}"]`)?.remove();

  const act = document.createElement('div');
  act.className = `act ${sideColor(from)}`;
  act.dataset.from = from;
  const art = drawReaction(id, sideColor(from));
  const text = document.createElement('b');
  text.textContent = EMOTES[id];
  act.append(art, text);
  stage.append(act);
  sound.emote(id);
  if (!mine) buzz([18, 50, 18]);

  const away = `0 ${(mine ? 0.75 : -0.75) * board.height}px`;
  animate(act, [
    { scale: 0.15, translate: away }, { scale: 1.18, translate: '0 0', offset: 0.6 }, { scale: 0.95, offset: 0.82 }, { scale: 1, translate: '0 0' },
  ], { duration: 340, easing: 'ease-out' });
  if (!calm.matches) actReaction(art, id);
  setTimeout(() => {
    const leaving = animate(act, { scale: [1, 1.15, 0], opacity: [1, 1, 0] }, { duration: 200, easing: 'ease-in', fill: 'forwards' });
    if (leaving) leaving.onfinish = () => act.remove();
    else act.remove();
  }, EMOTE_MS);
}

// ---- 프로필 사진 ----

const FACE = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="14" cy="17" r="2.6"/><circle cx="26" cy="17" r="2.6"/><path d="M13 24q7 7 14 0"/></svg>';
const ROBOT = '<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="10" y="14" width="7" height="6"/><rect x="23" y="14" width="7" height="6"/><path d="M13 27h14"/></svg>';

/** 사진이 없으면 돌에 표정을 그린다. */
function drawFace(el, src, robot = false) {
  const key = src ?? (robot ? 'robot' : 'face');
  if (el.face === key) return;
  el.face = key;
  if (!src) {
    el.innerHTML = robot ? ROBOT : FACE;
    return;
  }
  const image = new Image();
  image.alt = '';
  image.src = src;
  el.replaceChildren(image);
}

function drawProfile() {
  drawFace($('photo-face'), photo);
  $('photo-label').textContent = photo ? '프로필 사진 바꾸기' : '프로필 사진 넣기';
  $('photo-remove').hidden = !photo;
}
$('photo').addEventListener('change', async () => {
  const [file] = $('photo').files;
  $('photo').value = '';
  if (!file) return;
  try {
    photo = await shrinkPhoto(file);
    savePhoto(photo);
    $('home-notice').hidden = true;
    drawProfile();
    animate($('photo-face'), { scale: [0.5, 1.2, 0.95, 1] }, { duration: 360, easing: 'ease-out' });
  } catch {
    $('home-notice').textContent = '이 사진은 열 수 없어요. 다른 사진을 골라 주세요.';
    $('home-notice').hidden = false;
  }
});
$('photo-remove').addEventListener('click', () => {
  photo = null;
  savePhoto(null);
  drawProfile();
});
drawProfile();

// ---- 소리 ----

function drawSound() {
  $('sound').textContent = sound.muted ? '소리 켜기' : '소리 끄기';
}
$('sound').addEventListener('click', () => {
  sound.toggle();
  drawSound();
});
sound.init();
drawSound();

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
  session?.setHidden?.(document.hidden);
  if (document.hidden || !session) return;
  session.wake();
  if (view?.phase === 'playing') keepAwake();
});
// iOS Safari는 이 수신기가 있어야 :active 눌림을 보여 준다.
document.addEventListener('touchstart', () => {}, { passive: true });

// 새로고침하거나 앱을 다시 열면 하던 방으로, 초대 링크로 왔으면 그 방으로 간다.
const invited = new URLSearchParams(location.search).get('room')?.replace(/\D/g, '');
let saved = null;
try { saved = JSON.parse(sessionStorage.getItem(SAVE_KEY)); } catch { /* 깨진 기록은 버린다. */ }
if (SESSIONS[saved?.role] && (!invited || invited === saved.code)) start(saved.role, { saved });
else if (invited?.length === 6) start('guest', { code: invited });
