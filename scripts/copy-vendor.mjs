// peerjs 배포 파일을 웹앱 안으로 복사한다. 실행 중에 외부 CDN을 쓰지 않기 위해서다.
import { copyFile } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
await copyFile(new URL('node_modules/peerjs/dist/peerjs.min.js', root), new URL('public/vendor/peerjs.min.js', root));
await copyFile(new URL('node_modules/peerjs/LICENSE', root), new URL('public/vendor/peerjs.LICENSE.txt', root));
