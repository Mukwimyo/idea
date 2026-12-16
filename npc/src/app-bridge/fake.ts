import type { Clock } from './poster.js';
import type { AppBridge, AppCharacterRow, AppMessage, AppRoom, TypingTarget } from './types.js';

/** 시험용 앱. 실제 시간을 쓰지 않는다. */
export class FakeClock implements Clock {
  #now: number;
  readonly sleeps: number[] = [];
  constructor(start = Date.parse('2026-12-16T12:00:00Z')) {
    this.#now = start;
  }
  now(): Date {
    return new Date(this.#now);
  }
  async sleep(ms: number): Promise<void> {
    this.sleeps.push(ms);
    this.#now += ms;
  }
}

export class FakeAppBridge implements AppBridge {
  readonly botUserId = 'bot';
  rooms: AppRoom[] = [{ id: 'app-room', name: '정비고', show_typing_indicator: true }];
  messages: AppMessage[] = [];
  characters: AppCharacterRow[] = [];
  roomCharacters = new Map<string, string[]>();
  typingLog: (TypingTarget | null)[] = [];
  /** 지금 시각을 받아 사람이 입력 중인지 정한다. */
  humanTyping: (now: Date) => boolean = () => false;
  #sequence = 0n;

  addHumanMessage(content: string, characterName = '엘르', type = 'chat'): AppMessage {
    this.#sequence += 1n;
    const message: AppMessage = {
      id: `app-${this.#sequence}`,
      room_id: 'app-room',
      user_id: 'human',
      character_id: type === 'narration' ? null : `char-${characterName}`,
      character_name: type === 'narration' ? null : characterName,
      type,
      content,
      sequence_no: this.#sequence,
      created_at: new Date().toISOString(),
    };
    this.messages.push(message);
    return message;
  }

  async listRooms() {
    return structuredClone(this.rooms);
  }
  async getRoom(appRoomId: string) {
    return structuredClone(this.rooms.find((room) => room.id === appRoomId));
  }
  async listMessagesAfter(appRoomId: string, after: bigint, limit = 1000) {
    return this.messages
      .filter((row) => row.room_id === appRoomId && row.sequence_no > after)
      .slice(0, limit);
  }
  async listRecentMessages(appRoomId: string, limit: number) {
    return this.messages.filter((row) => row.room_id === appRoomId).slice(-limit);
  }
  async othersTyping(_appRoomId: string, now: Date) {
    return this.humanTyping(now);
  }
  async setTyping(_appRoomId: string, target: TypingTarget | null) {
    this.typingLog.push(target);
  }
  async sendLine(appRoomId: string, characterId: string, content: string, clientId: string) {
    const existing = this.messages.find((row) => row.id === `client-${clientId}`);
    if (existing) return existing;
    this.#sequence += 1n;
    const character = this.characters.find((row) => row.id === characterId);
    const message: AppMessage = {
      id: `client-${clientId}`,
      room_id: appRoomId,
      user_id: this.botUserId,
      character_id: characterId,
      character_name: character?.name ?? null,
      type: 'chat',
      content,
      sequence_no: this.#sequence,
      created_at: new Date().toISOString(),
    };
    this.messages.push(message);
    return message;
  }
  async listOwnCharacters() {
    return structuredClone(this.characters);
  }
  async createCharacter(name: string) {
    const row = { id: `char-${name}`, name };
    this.characters.push(row);
    return row;
  }
  async joinWithInvite(inviteCode: string, characterId: string) {
    const room = { id: `app-${inviteCode}`, name: inviteCode, show_typing_indicator: true };
    this.rooms.push(room);
    this.roomCharacters.set(room.id, [characterId]);
    return room;
  }
  async setRoomCharacters(appRoomId: string, characterIds: string[]) {
    this.roomCharacters.set(appRoomId, [...characterIds]);
  }
  async leaveRoom(appRoomId: string) {
    this.rooms = this.rooms.filter((room) => room.id !== appRoomId);
  }
}
