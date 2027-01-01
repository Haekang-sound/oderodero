// 프로필 사진. 이 폰에만 저장하고, 대국할 때 같은 방 사람들에게 직접 보낸다.
const KEY = 'oderodero-photo';
const SIZE = 128;
const MAX_LENGTH = 12000; // 한 번에 보낼 수 있는 크기(16KB)보다 작게

/** 상대가 보낸 값은 작은 JPEG일 때만 쓴다. */
export function cleanPhoto(value) {
  return typeof value === 'string' && value.length <= MAX_LENGTH
    && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(value) ? value : null;
}

export function loadPhoto() {
  try { return cleanPhoto(localStorage.getItem(KEY)); } catch { return null; }
}

export function savePhoto(photo) {
  try {
    if (photo) localStorage.setItem(KEY, photo);
    else localStorage.removeItem(KEY);
  } catch { /* 저장하지 못하면 이번에만 쓴다. */ }
}

/** 가운데를 정사각형으로 잘라 작은 JPEG로 만든다. 원본의 위치 정보 등은 남지 않는다. */
export async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const pen = canvas.getContext('2d');
    pen.fillStyle = '#fff';
    pen.fillRect(0, 0, SIZE, SIZE);
    pen.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, SIZE, SIZE);
    for (let quality = 0.82; quality > 0.1; quality -= 0.12) {
      const photo = cleanPhoto(canvas.toDataURL('image/jpeg', quality));
      if (photo) return photo;
    }
    throw new Error('too big');
  } finally {
    URL.revokeObjectURL(url);
  }
}
