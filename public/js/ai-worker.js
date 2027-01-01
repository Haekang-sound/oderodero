// 상 난이도의 계산이 화면을 멈추지 않게 따로 돌린다.
import { chooseMove } from './ai.js';
addEventListener('message', ({ data: { id, board, color, level } }) => {
  postMessage({ id, index: chooseMove(board, color, level) });
});
