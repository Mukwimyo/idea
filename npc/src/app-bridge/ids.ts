import { createHash } from 'node:crypto';

// 차례 줄의 client_message_id용 이름 공간 (임의로 고른 고정 UUID).
const NAMESPACE = '6f1b3c1e-2d4a-4f7e-9b8a-5c3d2e1f0a9b';

function toBytes(uuid: string): Buffer {
  return Buffer.from(uuid.replaceAll('-', ''), 'hex');
}

/** RFC 4122 UUID v5. 같은 이름은 항상 같은 UUID가 되어 다시 보내도 앱에 두 번 올라가지 않는다. */
export function uuidV5(name: string, namespace = NAMESPACE): string {
  const hash = createHash('sha1')
    .update(Buffer.concat([toBytes(namespace), Buffer.from(name, 'utf8')]))
    .digest();
  const bytes = hash.subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function lineClientMessageId(turnId: string, lineIndex: number): string {
  return uuidV5(`${turnId}:${lineIndex}`);
}
