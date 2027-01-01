// 난이도끼리 붙여 승률을 잰다. 예: node scripts/ai-match.mjs 40 150  (판 수, 상의 생각 시간 ms)
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { chooseMove } from '../public/js/ai.js';
import { newGame, applyMove, legalMoves, winner, BLACK, WHITE } from '../public/js/othello.js';

const pick = (level, s, ms) => {
  const moves = legalMoves(s.board, s.turn);
  return level === 'random' ? moves[Math.floor(Math.random() * moves.length)] : chooseMove(s.board, s.turn, level, ms);
};

if (isMainThread) {
  const games = Number(process.argv[2]) || 40;
  const ms = Number(process.argv[3]) || 150;
  const jobs = [['easy', 'random'], ['normal', 'easy'], ['hard', 'normal']]
    .flatMap(([a, b]) => Array.from({ length: games }, (_, n) => ({ a, b, n })));
  const table = {};
  // 시간제한이 있는 상의 실력이 깎이지 않게 코어를 절반만 쓴다.
  const workers = Math.max(1, Math.floor(availableParallelism() / 2));
  const started = Date.now();
  await Promise.all(Array.from({ length: workers }, () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { ms } });
    const next = () => (jobs.length ? worker.postMessage(jobs.pop()) : worker.terminate().then(resolve));
    worker.on('error', reject);
    worker.on('message', ({ a, b, result }) => {
      const row = (table[`${a} 대 ${b}`] ??= { 승: 0, 무: 0, 패: 0 });
      row[result]++;
      next();
    });
    next();
  })));
  console.table(table);
  console.log(`작업자 ${workers}개, ${((Date.now() - started) / 1000).toFixed(1)}초`);
} else {
  parentPort.on('message', ({ a, b, n }) => {
    const mine = n % 2 ? WHITE : BLACK;
    let s = newGame();
    for (let i = 0; i < 4; i++) s = applyMove(s, pick('random', s)); // 판마다 다른 초반
    while (!s.over) s = applyMove(s, pick(s.turn === mine ? a : b, s, workerData.ms));
    const won = winner(s.board);
    parentPort.postMessage({ a, b, result: !won ? '무' : won === mine ? '승' : '패' });
  });
}
