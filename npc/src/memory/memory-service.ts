import type { MemoryConfig } from '../config.js';
import type { NpcParticipant } from '../dialogue/speaker.js';
import type { EmbeddingProvider } from '../llm/embedding.js';
import type { ChatRequest, LLMProvider } from '../llm/types.js';
import type {
  DialogueParticipant,
  KnowledgeItem,
  Message,
  MessageId,
  NpcStore,
  Room,
} from '../store/types.js';
import {
  buildMemoryCandidates,
  hasMemoryEmbedding,
  memoryQuery,
  selectMemories,
} from './retrieve.js';
import type { MemoryCandidate } from './retrieve.js';
import { isUsableVector } from './similarity.js';
import {
  buildSummaryPrompt,
  includesMessage,
  isSmallTalkOnly,
  MEMORY_PROMPT_FORMAT,
  parseSummary,
} from './summarize.js';
import { MemoryProgressError } from './types.js';
import type { NewMemory } from './types.js';

type SummaryOptions = Pick<ChatRequest, 'model' | 'signal' | 'timeoutMs'>;

export class MemoryService {
  constructor(
    private readonly store: NpcStore,
    private readonly provider: LLMProvider,
    private readonly config: MemoryConfig,
    private readonly embedding?: EmbeddingProvider,
  ) {}

  async selectForTurn(input: {
    room: Room;
    speaker: NpcParticipant;
    participants: readonly DialogueParticipant[];
    history: readonly Message[];
    oldestHistoryId: MessageId | undefined;
    items: readonly KnowledgeItem[];
    now: Date;
  }): Promise<MemoryCandidate[]> {
    if (!this.config.enabled || !this.config.maxItems || !this.config.charBudget) return [];
    const { room, speaker, participants, history, oldestHistoryId, items, now } = input;
    const { embeddingModel, halfLifeHours } = this.config;
    const memories = await this.store.listMemories(speaker.persona_id);
    const { slug, version } = speaker.persona;
    const candidates = buildMemoryCandidates({
      memories,
      items,
      persona: { slug, profile: version.profile },
      roomId: room.id,
      oldestHistoryId,
      now,
    });
    if (!candidates.length) return [];
    const people = new Set(
      participants
        .filter(
          (participant) =>
            participant.left_at === null && participant.persona_id !== speaker.persona_id,
        )
        .map((participant) =>
          participant.persona === null ? participant.user_name : participant.persona.slug,
        ),
    );
    const query = memoryQuery(history, room.setting);
    const queryVector = candidates.some((candidate) =>
      hasMemoryEmbedding(candidate, embeddingModel),
    )
      ? (await this.embed([query]))[0]
      : undefined;
    return selectMemories(
      {
        candidates,
        query,
        embeddingModel,
        people,
        now,
        halfLifeHours,
        ...(queryVector ? { queryVector } : {}),
      },
      this.config,
    );
  }

  async afterTurn(
    roomId: string,
    options: SummaryOptions = {},
    onSummary?: () => void,
  ): Promise<void> {
    await this.summarizeRoom(roomId, false, undefined, options, onSummary);
  }

  async flush(roomId: string, personaId?: string, onSummary?: () => void): Promise<void> {
    await this.summarizeRoom(roomId, true, personaId, {}, onSummary);
  }

  private async summarizeRoom(
    roomId: string,
    flush: boolean,
    personaId: string | undefined,
    options: SummaryOptions,
    onSummary?: () => void,
  ): Promise<void> {
    if (!this.config.enabled) return;
    const [room, participants, history] = await Promise.all([
      this.store.getRoom(roomId),
      this.store.listParticipants(roomId),
      this.store.listMessages(roomId),
    ]);
    if (!room) throw new Error('대화방을 찾을 수 없습니다.');
    const npcs = new Map<string, NpcParticipant[]>();
    for (const participant of participants) {
      if (
        participant.persona === null ||
        (personaId !== undefined && participant.persona_id !== personaId)
      )
        continue;
      const periods = npcs.get(participant.persona_id) ?? [];
      periods.push(participant);
      npcs.set(participant.persona_id, periods);
    }
    const failures: unknown[] = [];
    for (const periods of npcs.values()) {
      if (!flush && periods.every(({ left_at }) => left_at !== null)) continue;
      try {
        await this.summarizePersona(
          room,
          periods,
          participants,
          history,
          flush,
          options,
          onSummary,
        );
      } catch (error) {
        if (flush || !(error instanceof MemoryProgressError && error.code === 'PNC08')) {
          failures.push(error);
        }
      }
    }
    if (failures.length === 1) throw failures[0];
    if (failures.length > 1)
      throw new AggregateError(failures, '여러 인물의 기억 요약에 실패했습니다.');
  }

  private async summarizePersona(
    room: Room,
    periods: readonly NpcParticipant[],
    participants: readonly DialogueParticipant[],
    history: readonly Message[],
    flush: boolean,
    options: SummaryOptions,
    onSummary?: () => void,
  ): Promise<void> {
    const speaker = periods.at(-1);
    if (!speaker) return;
    const { chunkMessages, minMessages, maxPerChunk, temperature, embeddingModel } = this.config;
    const progress = await this.store.getMemoryProgress(room.id, speaker.persona_id);
    let expectedLastMessageId = progress?.last_message_id ?? null;
    const pending = history.filter(
      (message) =>
        (expectedLastMessageId === null || message.id > expectedLastMessageId) &&
        periods.some((period) => includesMessage(period, message)),
    );
    if (pending.length < (flush ? minMessages : chunkMessages)) return;

    const limit = chunkMessages * 2;
    const end = flush ? pending.length : Math.min(pending.length, limit);
    for (let offset = 0; offset < end; offset += limit) {
      const chunk = pending.slice(offset, Math.min(offset + limit, end));
      const first = chunk[0];
      const last = chunk.at(-1);
      if (!first || !last) break;
      let memories: NewMemory[] = [];
      if (!isSmallTalkOnly(chunk)) {
        onSummary?.();
        const response = await this.provider.chat({
          ...options,
          temperature,
          messages: buildSummaryPrompt(speaker, room, chunk, participants),
        });
        const { items, malformed } = parseSummary(
          response.content,
          participants,
          maxPerChunk,
          new Date(last.created_at),
        );
        if (malformed) console.warn('기억 요약 형식 오류:', response.content);
        const vectors = await this.embed(items.map(({ content }) => content));
        memories = items.map((item, index) => {
          const vector = vectors[index];
          return {
            ...item,
            importance: 3,
            kind: 'episode',
            first_message_id: first.id,
            last_message_id: last.id,
            embedding: vector ?? null,
            embedding_model: vector ? embeddingModel : null,
            model: response.model,
            prompt_format: MEMORY_PROMPT_FORMAT,
          };
        });
      }
      await this.store.saveMemories({
        roomId: room.id,
        personaId: speaker.persona_id,
        expectedLastMessageId,
        newLastMessageId: last.id,
        memories,
      });
      expectedLastMessageId = last.id;
    }
  }

  private async embed(texts: string[]): Promise<(number[] | undefined)[]> {
    if (!this.config.embeddingModel || !this.embedding || !texts.length) return [];
    try {
      const vectors = await this.embedding.embed(texts);
      if (vectors.length !== texts.length) return [];
      return vectors.map((vector) => (isUsableVector(vector) ? vector : undefined));
    } catch {
      return [];
    }
  }
}
