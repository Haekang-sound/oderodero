// 로고를 한 곳에서 그려 SVG와 앱 아이콘 PNG로 내보낸다.
import { writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const GREEN = '#12784a';
const INK = '#0d1512';
const PAPER = '#ffffff';
const root = new URL('../', import.meta.url);

// 'ㅇ' 자리에 들어가는 돌. 검은 윗면 아래로 흰 뒷면이 비친다.
const disc = (x, y, r) => `<g stroke="none" transform="rotate(-24 ${x} ${y})">
    <ellipse cx="${x}" cy="${y + r * 0.27}" rx="${r}" ry="${r * 0.8}" fill="${PAPER}"/>
    <rect x="${x - r}" y="${y - r * 0.07}" width="${r * 2}" height="${r * 0.34}" fill="${PAPER}"/>
    <ellipse cx="${x}" cy="${y - r * 0.07}" rx="${r}" ry="${r * 0.8}" fill="${INK}"/>
  </g>`;
const O = `${disc(50, 29, 33)}<path d="M50 69V88M4 88H96"/>`;
const DE = '<path d="M44 15H12V78H46M48 46H66M66 6V95M90 2V98"/>';
const RO = '<path d="M14 11H86V33H16V55H88M50 55V88M4 88H96"/>';

const wordmark = [O, DE, RO, DE, RO].map((g, i) => `<g transform="translate(${i * 110} 0)">${g}</g>`).join('\n  ');
const wordmarkSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -6 540 108" role="img" aria-label="오데로데로">
  <g fill="none" stroke="${PAPER}" stroke-width="13">
  ${wordmark}
  </g>
</svg>
`;

// 아이콘은 '오' 한 글자. scale은 안전 영역에 맞춘 크기.
const icon = (scale, radius) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${radius}" fill="${GREEN}"/>
  <g transform="translate(256 256) scale(${scale}) translate(-50 -46)" fill="none" stroke="${PAPER}" stroke-width="14">${O}</g>
</svg>
`;

const out = (path, data) => writeFile(new URL(path, root), data);
await out('logo/wordmark.svg', wordmarkSvg);
await out('public/icons/wordmark.svg', wordmarkSvg);
// 어두운 배경에서는 검은 윗면에 흰 테두리를 둘러 돌 모양이 보이게 한다.
const wordmarkDark = wordmarkSvg.replace(`fill="${INK}"/>`, `fill="${INK}" stroke="${PAPER}" stroke-width="2.5"/>`);
await out('logo/wordmark-dark.svg', wordmarkDark);
await out('public/icons/wordmark-dark.svg', wordmarkDark);
await out('logo/icon.svg', icon(3.7, 112));
await out('public/icons/favicon.svg', icon(3.9, 112));
const png = (svg, size) => sharp(Buffer.from(svg), { density: 300 }).resize(size, size).png().toBuffer();
await out('public/icons/apple-touch-icon.png', await png(icon(3.7, 0), 180));
await out('public/icons/icon-192.png', await png(icon(3.7, 112), 192));
await out('public/icons/icon-512.png', await png(icon(3.7, 112), 512));
await out('public/icons/maskable-512.png', await png(icon(3, 0), 512));
await out('logo/icon-1024.png', await png(icon(3.7, 0), 1024));
await out('logo/wordmark.png', await sharp(Buffer.from(wordmarkSvg), { density: 300 }).resize(1600).flatten({ background: GREEN }).extend({ top: 120, bottom: 120, left: 120, right: 120, background: GREEN }).png().toBuffer());
