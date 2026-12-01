import { createHash } from 'node:crypto';
import type { DialogueConfig, MemoryConfig } from '../config.js';
import { filterKnowledge } from '../knowledge/filter.js';
import type { EmbeddingProvider } from '../llm/embedding.js';
import { OpenAICompatibleProvider } from '../llm/openai-compatible.js';
import type { ChatRequest, LLMProvider } from '../llm/types.js';
import { MemoryService } from '../memory/memory-service.js';
import type {
  DialogueParticipant,
  KnowledgeItem,
  Message,
  NewRating,
  NpcStore,
  Rating,
  SavedTurn,
} from '../store/types.js';
import {
  buildFactCheckMessages,
  factCheckCue,
  parseFactCheck,
  relatedKnowledge,
  relatedKnowledgeCue,
} from './fact-check.js';
import { postprocessResponse } from './postprocess.js';
import { buildPrompt, buildPromptHistory } from './prompt.js';
import { chooseSpeaker, participantName } from './speaker.js';
import type { PersonaProfile } from '../persona/types.js';

const dialogueErrorMessages = {
  room_not_found: '대화방을 찾을 수 없습니다.',
  room_closed: '이미 닫힌 대화방입니다.',
  no_speaker: '다음에 말할 NPC를 찾을 수 없습니다.',
  empty_response: '두 번 생성했지만 NPC의 응답이 비어 있습니다.',
};

export class DialogueError extends Error {
  constructor(readonly kind: keyof typeof dialogueErrorMessages) {
    super(dialogueErrorMessages[kind]);
    this.name = 'DialogueError';
  }
}

export interface TurnOptions extends Pick<ChatRequest, 'model' | 'timeoutMs' | 'signal'> {
  speaker?: string;
  rating?: Omit<NewRating, 'message_id'>;
  onMemorySummary?: () => void;
}

function participantNames(participant: DialogueParticipant): string[] {
  return [participantName(participant), ...(participant.persona?.version.profile.aliases ?? [])];
}

export class RoomService {
  private readonly memory?: MemoryService;

  constructor(
    private readonly store: NpcStore,
    private readonly provider: LLMProvider,
    private readonly config: DialogueConfig & { memory?: MemoryConfig },
    private readonly now: () => Date = () => new Date(),
    embedding?: EmbeddingProvider,
  ) {
    if (config.memory?.enabled) {
      const model = config.memory.embeddingModel;
      const embedder =
        embedding ??
        (model && provider instanceof OpenAICompatibleProvider
          ? provider.createEmbeddingProvider(model)
          : undefined);
      this.memory = new MemoryService(store, provider, config.memory, embedder);
    }
  }

  /** 관계 설정은 있지만 지금 대화방에 없는(또는 나간) 인물의 현재 이름과 관계 설명. 보관·삭제된 인물은 뺀다 */
  private async findAcquaintances(
    profile: PersonaProfile,
    participants: readonly DialogueParticipant[],
  ): Promise<{ name: string; description: string }[]> {
    const present = new Set(
      participants.flatMap((participant) =>
        participant.persona && participant.left_at === null ? [participant.persona.slug] : [],
      ),
    );
    const absent = (profile.relationships ?? []).filter(({ slug }) => !present.has(slug));
    if (!absent.length) return [];
    const personas = await this.store.listPersonas();
    const found = await Promise.all(
      absent.map(async ({ slug, description }) => {
        const persona = personas.find((item) => item.slug === slug && item.archived_at === null);
        const version =
          persona?.current_version_id &&
          (await this.store.getPersonaVersion(persona.current_version_id));
        return version ? [{ name: version.profile.name, description }] : [];
      }),
    );
    return found.flat();
  }

  async runTurn(
    roomId: string,
    options: TurnOptions = {},
  ): Promise<SavedTurn & { memoryCount: number }> {
    const room = await this.store.getRoom(roomId);
    if (!room) throw new DialogueError('room_not_found');
    if (room.closed_at !== null) throw new DialogueError('room_closed');

    const [participants, history, items] = await Promise.all([
      this.store.listParticipants(roomId),
      this.store.listMessages(roomId),
      this.store.listKnowledgeItems(),
    ]);
    const { speaker: requestedSpeaker, rating, onMemorySummary, ...requestOptions } = options;
    const speaker = chooseSpeaker(participants, history, requestedSpeaker);
    if (!speaker) throw new DialogueError('no_speaker');

    const { slug, version } = speaker.persona;
    const now = this.now();
    const knowledge = filterKnowledge(
      items,
      { slug, profile: version.profile },
      now,
      this.config.knowledgeCharBudget,
    );
    const factCue = await this.checkFacts(knowledge, participants, history);
    const promptInput = {
      ...(factCue ? { factCue } : {}),
      speaker,
      room,
      participants,
      knowledge,
      history,
      limits: this.config,
      acquaintances: await this.findAcquaintances(version.profile, participants),
    };
    const promptHistory = buildPromptHistory(promptInput);
    const memories =
      (await this.memory?.selectForTurn({
        room,
        speaker,
        participants,
        history,
        oldestHistoryId: promptHistory.historyMessageIds[0],
        items,
        now,
      })) ?? [];
    const prompt = buildPrompt({ ...promptInput, memory: { items: memories, now } }, promptHistory);
    const request: ChatRequest = {
      ...requestOptions,
      messages: prompt.messages,
      temperature: this.config.temperature,
      maxTokens: this.config.maxTokens,
      ...(this.config.topP !== undefined ? { topP: this.config.topP } : {}),
      ...(this.config.frequencyPenalty !== undefined
        ? { frequencyPenalty: this.config.frequencyPenalty }
        : {}),
      ...(this.config.presencePenalty !== undefined
        ? { presencePenalty: this.config.presencePenalty }
        : {}),
    };
    const names = participantNames(speaker);
    const others = participants.filter(({ id }) => id !== speaker.id).flatMap(participantNames);
    const clean = (raw: string) => postprocessResponse(raw, names, others);

    let response = await this.provider.chat(request);
    let content = clean(response.content);
    if (!content) {
      response = await this.provider.chat(request);
      content = clean(response.content);
    }
    if (!content) throw new DialogueError('empty_response');

    const system = prompt.messages[0].content;
    const saved = await this.store.saveGeneratedTurn({
      message: { room_id: roomId, participant_id: speaker.id, content },
      snapshot: { content: system, sha256: createHash('sha256').update(system).digest('hex') },
      generation: {
        persona_version_id: version.id,
        history_message_ids: prompt.historyMessageIds,
        memory_ids: prompt.memoryIds,
        prompt_format: prompt.prompt_format,
        provider: this.provider.name,
        model: response.model,
        options: response.options,
        finish_reason: response.finishReason,
        usage: response.usage ?? null,
        latency_ms: Math.round(response.latencyMs),
        raw_content: response.content === content ? null : response.content,
      },
      expectedLastMessageId: history.at(-1)?.id ?? null,
      ...(rating ? { rating } : {}),
    });
    try {
      await this.memory?.afterTurn(roomId, requestOptions, onMemorySummary);
    } catch (error) {
      console.warn(
        '발화는 저장했지만 기억 요약에 실패했습니다:',
        error instanceof Error ? error.message : error,
      );
    }
    return { ...saved, memoryCount: memories.length };
  }

  // 사실 짚기 (D-018-C). 직전 발화가 사용자면 [아는 것]에 비춰 확인한다. 실패해도 대화는 이어 간다
  private async checkFacts(
    knowledge: readonly KnowledgeItem[],
    participants: readonly DialogueParticipant[],
    history: readonly Message[],
  ): Promise<string | undefined> {
    if (!this.config.factCheck) return undefined;
    const last = history.at(-1);
    const author = last && participants.find(({ id }) => id === last.participant_id);
    if (!last || !author || author.persona_id) return undefined;
    // 글자가 겹치는 지식이 있으면 호출 없이 그 지식을 떠올리게 한다. "모름" 오판으로 아는 일을 모른다고 하는 것을 막는다
    const related = relatedKnowledge(knowledge, last.content);
    if (related.length) return relatedKnowledgeCue(related);
    try {
      const response = await this.provider.chat({
        messages: buildFactCheckMessages(knowledge, last.content),
        temperature: 0,
        maxTokens: 100,
      });
      return factCheckCue(parseFactCheck(response.content));
    } catch (error) {
      console.warn('사실 짚기에 실패했습니다:', error instanceof Error ? error.message : error);
      return undefined;
    }
  }

  async flushMemory(roomId: string, personaId?: string, onSummary?: () => void): Promise<void> {
    await this.memory?.flush(roomId, personaId, onSummary);
  }

  async rateMessage(input: NewRating): Promise<Rating> {
    return this.store.addRating(input);
  }
}
