// 오셀로 돌 얼굴로 그린 리액션. 보낸 사람의 돌 색으로 칠하고, 눈·입·혀 같은 부위를 따로 움직인다.
import { BEATS, EMOTE_MS } from './emotes.js';

const at = (seconds) => Math.min(1, (seconds * 1000) / EMOTE_MS);
const range = (n) => Array.from({ length: n }, (_, i) => i);

const face = (inside, outside = '') => `<svg viewBox="0 0 120 120" aria-hidden="true">
  <g class="body">
    <circle cx="60" cy="67" r="44" fill="var(--side)"/><circle cx="60" cy="60" r="44" fill="var(--skin)"/>
    <g fill="none" stroke="var(--ink-line)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">${inside}</g>
  </g>${outside}
</svg>`;
const solid = 'stroke="none" fill="var(--ink-line)"';
const drop = (x, y) => `<path class="drop" d="M${x} ${y - 8}q7 9 0 14q-7-5 0-14z" fill="#4dabf7"/>`;
const emoji = (icon) => `<span class="emoji">${icon}</span>`;

const MELONG = {
  art: face(`<circle cx="43" cy="49" r="7.5" ${solid}/><circle cx="45" cy="50.5" r="3.2" stroke="none" fill="var(--skin)"/>
    <path d="M69 41l14 8-14 8"/>
    <g class="tongue" stroke="none"><path d="M46 71h28v24a14 14 0 0 1-28 0z" fill="#ff5d7d"/><path d="M60 74v19" stroke="#c92a4b" stroke-width="3"/></g>
    <path d="M37 69q23 9 46 0"/>`),
  act(move) {
    const inside = 'rotate(0deg) scaleY(.04)';
    const tongue = [{ transform: inside }];
    const head = [{ transform: 'rotate(0deg)' }];
    BEATS.melong.filter((_, i) => i % 2).forEach((beat, i) => {
      const side = i % 2 ? -1 : 1;
      tongue.push(
        { transform: inside, offset: at(beat - 0.03) },
        { transform: `rotate(${18 * side}deg) scaleY(1.3)`, offset: at(beat + 0.05) },
        { transform: `rotate(${-18 * side}deg) scaleY(1.1)`, offset: at(beat + 0.12) },
        { transform: `rotate(${12 * side}deg) scaleY(1.2)`, offset: at(beat + 0.18) },
        { transform: inside, offset: at(beat + 0.23) },
      );
      head.push({ transform: `rotate(${-13 * side}deg)`, offset: at(beat + 0.08) });
    });
    move('.tongue', [...tongue, { transform: inside }], { origin: '60px 71px' });
    move('.body', [...head, { transform: 'rotate(0deg)' }]);
  },
};

const LAUGH = {
  art: face(`<path d="M34 51q9-14 18 0M68 51q9-14 18 0"/>
    <g class="mouth"><path d="M37 64h46a23 23 0 0 1-46 0z" ${solid}/><path d="M48 82q12-10 24 0q-5 5-12 5t-12-5z" stroke="none" fill="#ff5d7d"/></g>`,
  drop(20, 52) + drop(100, 52)),
  act(move) {
    const mouth = [{ transform: 'scaleY(.5)' }];
    for (const beat of BEATS.laugh) {
      mouth.push({ transform: 'scaleY(1.2)', offset: at(beat) }, { transform: 'scaleY(.55)', offset: at(beat + 0.09) });
    }
    move('.mouth', [...mouth, { transform: 'scaleY(1)' }], { origin: '60px 64px' });
    // 들썩이다가 오른쪽, 왼쪽으로 데굴데굴 구른다.
    move('.body', [
      { transform: 'translate(0, 0) rotate(0deg)' }, { transform: 'translate(0, -9px) rotate(-7deg)', offset: 0.07 },
      { transform: 'translate(0, 0) rotate(7deg)', offset: 0.14 }, { transform: 'translate(0, -9px) rotate(-7deg)', offset: 0.21 },
      { transform: 'translate(0, 0) rotate(0deg)', offset: 0.28 },
      { transform: 'translate(46px, 0) rotate(360deg)', offset: 0.5 },
      { transform: 'translate(-46px, 0) rotate(-360deg)', offset: 0.82 },
      { transform: 'translate(0, 0) rotate(0deg)' },
    ]);
    move('.drop', [
      { transform: 'translate(0, 0) scale(0)' }, { transform: 'translate(0, 0) scale(1)', offset: 0.3 },
      { transform: 'translate(var(--out), 34px) scale(.4)', opacity: 1, offset: 0.95 }, { opacity: 0 },
    ], { duration: 480, iterations: 4, each: (el, i) => el.style.setProperty('--out', i ? '22px' : '-22px') });
  },
};

const CRY = {
  art: face(`<path d="M34 46q9 10 18 0M68 46q9 10 18 0"/>
    <path class="stream" d="M43 56v30M77 56v30" stroke="#4dabf7" stroke-width="9"/>
    <ellipse class="mouth" cx="60" cy="78" rx="11" ry="12" ${solid}/>`,
  `<ellipse class="puddle" cx="60" cy="112" rx="52" ry="8" fill="#4dabf7"/><g class="fountain">${range(16).map((i) => drop(i % 2 ? 80 : 40, 46)).join('')}</g>`),
  act(move) {
    const mouth = [{ transform: 'scale(.5)' }];
    const body = [{ transform: 'translateY(0) scale(1, 1)' }];
    for (const beat of BEATS.cry) {
      mouth.push({ transform: 'scale(1.25, 1.4)', offset: at(beat + 0.1) }, { transform: 'scale(.7, .6)', offset: at(beat + 0.4) });
      body.push({ transform: 'translateY(-7px) scale(.96, 1.06)', offset: at(beat + 0.1) }, { transform: 'translateY(3px) scale(1.05, .95)', offset: at(beat + 0.4) });
    }
    move('.mouth', [...mouth, { transform: 'scale(1)' }], { origin: '60px 78px' });
    move('.body', [...body, { transform: 'none' }], { origin: '60px 104px' });
    move('.stream', [{ transform: 'scaleY(.8)' }, { transform: 'scaleY(1.25)' }, { transform: 'scaleY(.8)' }], { origin: '60px 56px', duration: 230, iterations: 10 });
    move('.puddle', [{ transform: 'scale(.1)' }, { transform: 'scale(1.25, 1.1)' }], { origin: '60px 112px' });
    // 눈물이 양옆으로 포물선을 그리며 솟구친다.
    move('.drop', (i) => {
      const side = i % 2 ? 1 : -1;
      const reach = 22 + (i * 7) % 30;
      return [0, 0.25, 0.5, 0.75, 1].map((t) => ({
        transform: `translate(${side * reach * t}px, ${-95 * t + 155 * t * t}px) scale(${0.5 + 0.7 * t})`,
        opacity: t === 1 ? 0 : 1,
      }));
    }, { duration: 620, iterations: 3, delay: (i) => (i * 37) % 560 });
  },
};

const SLEEPY = {
  art: face(`<path class="lids" d="M34 52h18M68 52h18"/>
    <g class="awake" opacity="0"><circle cx="43" cy="50" r="10" ${solid}/><circle cx="77" cy="50" r="10" ${solid}/>
      <circle cx="43" cy="50" r="3.5" stroke="none" fill="var(--skin)"/><circle cx="77" cy="50" r="3.5" stroke="none" fill="var(--skin)"/></g>
    <ellipse class="mouth" cx="58" cy="77" rx="9" ry="10" ${solid}/>
    <circle class="bubble" cx="80" cy="76" r="13" fill="#a5d8ff" fill-opacity=".85" stroke="#fff" stroke-width="2"/>`,
  `<g class="zs" fill="none" stroke="#ffd43b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">
    <path class="z" d="M100 28h13l-13 14h13"/><path class="z" d="M112 6h10l-10 11h10"/></g>`),
  act(move) {
    const pop = at(BEATS.pop);
    // 크게 하품한 뒤 꾸벅꾸벅 졸다가, 콧방울이 터지면 화들짝 깬다.
    move('.mouth', [
      { transform: 'scale(.4, .15)' }, { transform: 'scale(1.5, 1.7)', offset: 0.2 }, { transform: 'scale(1.5, 1.7)', offset: 0.33 },
      { transform: 'scale(.4, .2)', offset: 0.43 }, { transform: 'scale(.4, .2)', offset: pop }, { transform: 'scale(.8)', offset: pop + 0.04 }, { transform: 'scale(.7)' },
    ], { origin: '58px 77px' });
    move('.body', [
      { transform: 'rotate(0deg) scale(1, 1)' }, { transform: 'rotate(-6deg) scale(.95, 1.08)', offset: 0.22 },
      { transform: 'rotate(-6deg) scale(.95, 1.08)', offset: 0.33 }, { transform: 'rotate(0deg) scale(1, 1)', offset: 0.43 },
      { transform: 'rotate(17deg) scale(1, 1)', offset: 0.55 }, { transform: 'rotate(8deg) scale(1, 1)', offset: 0.6 },
      { transform: 'rotate(25deg) scale(1, 1)', offset: pop }, { transform: 'rotate(-9deg) scale(.95, 1.1)', offset: pop + 0.05 },
      { transform: 'rotate(4deg) scale(1, 1)', offset: pop + 0.12 }, { transform: 'rotate(0deg) scale(1, 1)' },
    ], { origin: '60px 104px' });
    move('.lids', [{ opacity: 1 }, { opacity: 1, offset: pop }, { opacity: 0, offset: pop + 0.01 }, { opacity: 0 }]);
    move('.awake', [
      { opacity: 0, transform: 'scale(.4)' }, { opacity: 0, transform: 'scale(.4)', offset: pop }, { opacity: 1, transform: 'scale(1.25)', offset: pop + 0.04 },
      { opacity: 1, transform: 'scale(1)', offset: pop + 0.1 }, { opacity: 1, transform: 'scale(1)' },
    ], { origin: '60px 50px' });
    move('.bubble', [
      { transform: 'scale(0)' }, { transform: 'scale(0)', offset: 0.42 }, { transform: 'scale(.9)', offset: 0.54 },
      { transform: 'scale(.6)', offset: 0.6 }, { transform: 'scale(1.5)', opacity: 1, offset: pop - 0.005 }, { transform: 'scale(2)', opacity: 0, offset: pop + 0.02 }, { transform: 'scale(0)', opacity: 0 },
    ], { origin: '68px 72px' });
    move('.z', [
      { transform: 'translate(-6px, 20px) scale(.4)', opacity: 0 }, { opacity: 1, offset: 0.35 }, { transform: 'translate(8px, -16px) scale(1.15)', opacity: 0 },
    ], { origin: '106px 30px', duration: 700, delay: (i) => 900 + i * 200 });
  },
};

const ANGRY = {
  art: face(`<circle class="heat" cx="60" cy="60" r="44" stroke="none" fill="#f03e3e" opacity=".8"/>
    <g class="brows"><path d="M31 37l21 10M89 37l-21 10"/></g>
    <circle cx="44" cy="56" r="6" ${solid}/><circle cx="76" cy="56" r="6" ${solid}/>
    <path class="teeth" d="M38 80l7.3-8 7.3 8 7.4-8 7.4 8 7.3-8 7.3 8"/>`,
  `<g class="steam" fill="#fff">${range(12).map((i) => `<circle class="puff" cx="${i % 2 ? 104 : 16}" cy="56" r="8" opacity="0"/>`).join('')}</g>`),
  act(move) {
    move('.heat', [{ opacity: 0 }, { opacity: 0.85, offset: 0.4 }, { opacity: 0.85, offset: 0.9 }, { opacity: 0.4 }]);
    // 부들부들 떨며 부풀었다가, 김을 뿜을 때마다 들썩인다.
    const body = range(16).map((i) => ({
      transform: `translate(${i % 2 ? 2.5 : -2.5}px, 0) scale(${1 + i * 0.011})`, offset: (i / 16) * at(BEATS.steam[0]),
    }));
    for (const beat of BEATS.steam) {
      body.push({ transform: 'translate(0, 5px) scale(1.2, 1.02)', offset: at(beat) }, { transform: 'translate(0, -8px) scale(1.04, 1.18)', offset: at(beat + 0.13) },
        { transform: 'translate(0, 0) scale(1.1)', offset: at(beat + 0.28) });
    }
    move('.body', [...body, { transform: 'none' }], { origin: '60px 104px' });
    move('.brows', [{ transform: 'translateY(0)' }, { transform: 'translateY(5px)' }, { transform: 'translateY(0)' }], { duration: 380, iterations: 6 });
    move('.teeth', [{ transform: 'translateX(-2px)' }, { transform: 'translateX(2px)' }, { transform: 'translateX(-2px)' }], { duration: 110, iterations: 20 });
    move('.puff', (i) => {
      const side = i % 2 ? 1 : -1;
      const high = (i >> 1) % 2;
      return [
        { transform: 'translate(0, 0) scale(.3)', opacity: 1 },
        { transform: `translate(${side * (high ? 24 : 34)}px, ${high ? -22 : -6}px) scale(1.5)`, opacity: 0.9, offset: 0.55 },
        { transform: `translate(${side * (high ? 32 : 48)}px, ${high ? -42 : -16}px) scale(2)`, opacity: 0 },
      ];
    }, { duration: 420, fill: 'none', delay: (i) => BEATS.steam[Math.floor(i / 4)] * 1000, each: (el, i) => { el.style.transformOrigin = `${i % 2 ? 104 : 16}px 56px`; } });
  },
};

const SMIRK = {
  art: emoji('😏'),
  act: (move) => move('.emoji', [
    { transform: 'none' }, { transform: 'translateX(-26px) rotate(-14deg)', offset: 0.2 }, { transform: 'translateX(-26px) rotate(-14deg)', offset: 0.4 },
    { transform: 'scale(1.45) rotate(8deg)', offset: 0.55 }, { transform: 'scale(1.45) rotate(8deg)', offset: 0.85 }, { transform: 'none' },
  ]),
};
const TURTLE = {
  art: emoji('🐢'),
  act: (move) => move('.emoji', range(13).map((i) => ({
    transform: `translate(${70 - i * 11.6}px, ${i % 2 ? -5 : 0}px) rotate(${i % 2 ? 5 : -3}deg)`,
  })), { easing: 'ease-in-out' }),
};
const BYE = {
  art: emoji('👋'),
  act: (move) => move('.emoji', range(11).map((i) => ({
    transform: `rotate(${i === 0 || i === 10 ? 0 : i % 2 ? 24 : -18}deg)`,
  })), { origin: '60% 90%', easing: 'ease-in-out' }),
};

// emotes.js와 같은 순서
const REACTIONS = [MELONG, LAUGH, CRY, SLEEPY, ANGRY, SMIRK, TURTLE, BYE];

/** 리액션 그림을 만든다. color는 보낸 사람의 돌 색('black' | 'white'). */
export function drawReaction(id, color) {
  const el = document.createElement('div');
  el.className = `react ${color}`;
  el.innerHTML = REACTIONS[id].art;
  return el;
}

/** 부위들을 한 번 연기시킨다. */
export function actReaction(el, id) {
  REACTIONS[id].act((selector, frames, { origin, each, delay = 0, ...options } = {}) => {
    el.querySelectorAll(selector).forEach((part, i) => {
      part.style.transformOrigin = origin ?? (part.closest('svg') ? '60px 60px' : '50% 50%');
      each?.(part, i);
      part.animate(typeof frames === 'function' ? frames(i) : frames, {
        duration: EMOTE_MS, fill: 'both', delay: typeof delay === 'function' ? delay(i) : delay, ...options,
      });
    });
  });
}
