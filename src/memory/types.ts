import type { MessageId } from '../store/types.js';

export interface NewMemory {
  kind: 'episode';
  content: string;
  importance: number;
  about: string[];
  first_message_id: MessageId | null;
  last_message_id: MessageId | null;
  embedding: number[] | null;
  embedding_model: string | null;
  model: string;
  prompt_format: string;
}

export interface Memory extends NewMemory {
  id: string;
  persona_id: string;
  room_id: string | null;
  created_at: string;
  archived_at: string | null;
}

export interface MemoryProgress {
  room_id: string;
  persona_id: string;
  last_message_id: MessageId;
  updated_at: string;
}

export interface SaveMemories {
  roomId: string;
  personaId: string;
  expectedLastMessageId: MessageId | null;
  newLastMessageId: MessageId;
  memories: readonly NewMemory[];
}

export class MemoryProgressError extends Error {
  constructor(readonly code: 'PNC08' | 'PNC09') {
    super(
      code === 'PNC08'
        ? '기억 요약 진행이 이미 변경되었습니다.'
        : '새 요약 진행은 이전 진행보다 뒤의 발화여야 합니다.',
    );
    this.name = 'MemoryProgressError';
  }
}
