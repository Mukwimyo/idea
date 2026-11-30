import { createHash } from 'node:crypto';
import type { DialogueConfig } from '../config.js';
import { filterKnowledge } from '../knowledge/filter.js';
import type { ChatRequest, LLMProvider } from '../llm/types.js';
import type {
  DialogueParticipant,
  NewRating,
  NpcStore,
  Rating,
  SavedTurn,
} from '../store/types.js';
import { postprocessResponse } from './postprocess.js';
import { buildPrompt } from './prompt.js';
import { chooseSpeaker, participantName } from './speaker.js';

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
}

function participantNames(participant: DialogueParticipant): string[] {
  return [participantName(participant), ...(participant.persona?.version.profile.aliases ?? [])];
}

export class RoomService {
  constructor(
    private readonly store: NpcStore,
    private readonly provider: LLMProvider,
    private readonly config: DialogueConfig,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async runTurn(roomId: string, options: TurnOptions = {}): Promise<SavedTurn> {
    const room = await this.store.getRoom(roomId);
    if (!room) throw new DialogueError('room_not_found');
    if (room.closed_at !== null) throw new DialogueError('room_closed');

    const [participants, history, items] = await Promise.all([
      this.store.listParticipants(roomId),
      this.store.listMessages(roomId),
      this.store.listKnowledgeItems(),
    ]);
    const { speaker: requestedSpeaker, rating, ...requestOptions } = options;
    const speaker = chooseSpeaker(participants, history, requestedSpeaker);
    if (!speaker) throw new DialogueError('no_speaker');

    const { slug, version } = speaker.persona;
    const knowledge = filterKnowledge(
      items,
      { slug, profile: version.profile },
      this.now(),
      this.config.knowledgeCharBudget,
    );
    const prompt = buildPrompt({
      speaker,
      room,
      participants,
      knowledge,
      history,
      limits: this.config,
    });
    const request: ChatRequest = {
      ...requestOptions,
      messages: prompt.messages,
      temperature: this.config.temperature,
      maxTokens: this.config.maxTokens,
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
    return this.store.saveGeneratedTurn({
      message: { room_id: roomId, participant_id: speaker.id, content },
      snapshot: { content: system, sha256: createHash('sha256').update(system).digest('hex') },
      generation: {
        persona_version_id: version.id,
        history_message_ids: prompt.historyMessageIds,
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
  }

  async rateMessage(input: NewRating): Promise<Rating> {
    return this.store.addRating(input);
  }
}
