# 오데로데로

방 번호로 만나 두거나 AI와 혼자 두는 오셀로 웹앱. 아이폰 Safari와 안드로이드 Chrome에서 링크로 연다.

게임 열기: https://haekang-sound.github.io/oderodero/

## 구조

- 방을 만든 폰이 서버다. 모든 수는 방장 쪽 `room.js`가 검사하고, 참가자는 요청만 보낸다.
- 두 폰은 WebRTC로 직접 주고받는다. 처음 서로를 찾을 때만 PeerJS 무료 중개 서버를 쓴다.
- 게임용 서버와 데이터베이스는 없다. 대국은 방장 탭의 `sessionStorage`에만 남아, 새로고침해도 이어진다.

| 파일 | 역할 |
| --- | --- |
| `public/js/othello.js` | 오셀로 규칙 |
| `public/js/room.js` | 방장 쪽 판정, 승수, 재대국 |
| `public/js/session.js` | 방 열기, 입장, 끊김 복구 |
| `public/js/clock.js` | 한 수 30초 제한 시간 |
| `public/js/solo.js`, `ai.js`, `ai-worker.js` | 혼자 두기와 AI(하·중·상) |
| `public/js/emotes.js`, `reactions.js` | 리액션 목록과 박자, 그림과 움직임 |
| `public/js/sound.js` | 합성한 소리 |
| `public/js/profile.js` | 프로필 사진 줄이기와 검사 |
| `public/js/main.js` | 화면 |
| `logo/` | 로고 원본(SVG, PNG) |

## 명령

- `npm.cmd run dev`: 이 PC에서만 열기 (http://localhost:5178)
- `npm.cmd run lan`: 같은 와이파이의 폰에서도 열기
- `npm.cmd test`: 규칙과 방 진행 테스트
- `npm.cmd run ai:match`: 난이도끼리 붙여 승률 재기
- `npm.cmd run icons`: 로고와 아이콘 다시 만들기

배포할 것은 `public/` 폴더뿐이다. `main`에 push하면 GitHub Actions가 테스트를 돌린 뒤 GitHub Pages에 올린다.

## 규칙

- 한 방에 대국자 2명과 관전자 8명까지 들어온다. 자리가 차 있으면 자동으로 관전자가 된다.
- 한 수에 30초이고, 지나면 방장 폰이 둘 수 있는 칸에 아무 데나 대신 둔다. 참가자가 끊긴 동안에는 멈춘다.
- 참가자가 끊기면 자리를 10초 남겨 두고, 그 뒤에는 관전자가 이어 둘 수 있다.
- 프로필 사진은 각자 폰에만 저장되고, 방에 들어갈 때 방장에게 보내진다. 화면에는 대국자 사진만 나온다.

## 알려 둘 점

- 방장이 게임 화면을 닫거나 오래 다른 앱에 있으면 대국이 멈춘다. 돌아오면 다시 이어진다.
- 일부 회사·통신사 망은 두 폰의 직접 연결을 막을 수 있다.
