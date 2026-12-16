import type { DialogueParticipant, NpcStore, Room } from '../store/types.js';
import type { AppBridge, AppMessage } from './types.js';

/** 역극 대사로 복사하는 앱 메시지 종류. 입장·이미지 등은 건너뛴다. */
const copiedTypes = new Set(['chat', 'narration']);
export const narrationName = '나레이션';

export interface SyncResult {
  copied: number;
  lastSequence: bigint;
}

/**
 * 앱 방의 새 메시지를 NPC 방으로 복사한다 (D-026 3 "동기화").
 * 봇이 멤버인 방만 읽히므로 사용자가 허락한 방만 복사된다.
 */
export async function syncAppMessages(
  store: NpcStore,
  bridge: AppBridge,
  room: Room,
  pageSize = 500,
): Promise<SyncResult> {
  if (!room.app_room_id) throw new Error('앱 방에 연결되지 않은 대화방입니다.');
  const personaByCharacter = new Map(
    (await store.listAppCharacters()).map((row) => [row.app_character_id, row.persona_id]),
  );
  let participants = await store.listParticipants(room.id);
  let cursor = room.last_synced_sequence;
  let copied = 0;

  for (;;) {
    const batch = await bridge.listMessagesAfter(room.app_room_id, cursor, pageSize);
    if (batch.length === 0) break;
    for (const message of batch) {
      if (!copiedTypes.has(message.type) || !message.content) continue;
      if (await store.getMessageByAppMessageId(message.id)) continue;
      const participant = await findOrAddParticipant(
        store,
        room.id,
        participants,
        message,
        bridge.botUserId,
        personaByCharacter,
      );
      if (!participants.some((row) => row.id === participant.id)) {
        participants = await store.listParticipants(room.id);
      }
      await store.addMessage({
        room_id: room.id,
        participant_id: participant.id,
        content: message.content,
        app_message_id: message.id,
        app_sequence_no: message.sequence_no,
      });
      copied += 1;
    }
    const last = batch.at(-1)!.sequence_no;
    await store.advanceSyncedSequence(room.id, cursor, last);
    cursor = last;
    if (batch.length < pageSize) break;
  }
  return { copied, lastSequence: cursor };
}

async function findOrAddParticipant(
  store: NpcStore,
  roomId: string,
  participants: DialogueParticipant[],
  message: AppMessage,
  botUserId: string,
  personaByCharacter: Map<string, string>,
) {
  const active = participants.filter((row) => row.left_at === null);
  const personaId =
    message.user_id === botUserId && message.character_id
      ? personaByCharacter.get(message.character_id)
      : undefined;
  if (personaId) {
    const existing = active.find((row) => row.persona_id === personaId);
    if (existing) return existing;
    return store.addParticipant(
      roomId,
      { persona_id: personaId, user_name: null },
      { app_user_id: botUserId, app_character_id: message.character_id },
    );
  }
  // 사람 캐릭터는 앱 캐릭터마다, 나레이션은 보낸 사람마다 참여자 하나.
  const existing = active.find(
    (row) =>
      row.persona_id === null &&
      row.app_character_id === message.character_id &&
      (message.character_id !== null || row.app_user_id === message.user_id),
  );
  if (existing) return existing;
  return store.addParticipant(
    roomId,
    { persona_id: null, user_name: message.character_name ?? narrationName },
    { app_user_id: message.user_id, app_character_id: message.character_id },
  );
}
