/** 역극 앱에서 읽은 메시지 (`public.messages` 일부). */
export interface AppMessage {
  id: string;
  room_id: string;
  user_id: string;
  character_id: string | null;
  /** 캐릭터 이름. 나레이션 등 캐릭터가 없으면 null. */
  character_name: string | null;
  type: string;
  content: string;
  sequence_no: bigint;
  created_at: string;
}

export interface AppRoom {
  id: string;
  name: string;
  show_typing_indicator: boolean;
}

export interface AppCharacterRow {
  id: string;
  name: string;
}

export interface TypingTarget {
  characterId: string;
  characterName: string;
}

/**
 * 봇 계정으로 본 역극 앱 (D-026 2). 봇이 멤버인 방만 보이고 쓸 수 있다.
 * 앱 스키마를 바꾸지 않고 기존 RPC와 RLS만 쓴다.
 */
export interface AppBridge {
  readonly botUserId: string;
  listRooms(): Promise<AppRoom[]>;
  getRoom(appRoomId: string): Promise<AppRoom | undefined>;
  /** sequence_no 오름차순. 지운 메시지는 뺀다. */
  listMessagesAfter(
    appRoomId: string,
    afterSequence: bigint,
    limit?: number,
  ): Promise<AppMessage[]>;
  /** 최근 메시지 limit개를 오래된 것부터. */
  listRecentMessages(appRoomId: string, limit: number): Promise<AppMessage[]>;
  /** 봇이 아닌 멤버가 지금 입력 중인지. */
  othersTyping(appRoomId: string, now: Date): Promise<boolean>;
  /** null이면 입력 중 표시를 끈다. */
  setTyping(appRoomId: string, target: TypingTarget | null, expiresAt: Date | null): Promise<void>;
  sendLine(
    appRoomId: string,
    characterId: string,
    content: string,
    clientMessageId: string,
  ): Promise<AppMessage>;
  listOwnCharacters(): Promise<AppCharacterRow[]>;
  createCharacter(name: string): Promise<AppCharacterRow>;
  /** 초대 코드로 입장한다. 입장 메시지는 남기지 않는다. */
  joinWithInvite(inviteCode: string, characterId: string): Promise<AppRoom>;
  /** 봇의 그 방 캐릭터 목록을 바꾼다(`replace_room_character_pool`). */
  setRoomCharacters(appRoomId: string, characterIds: string[]): Promise<void>;
  leaveRoom(appRoomId: string): Promise<void>;
}
