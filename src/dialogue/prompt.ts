import type { DialogueConfig } from '../config.js';
import { formatKnowledgeItem } from '../knowledge/filter.js';
import type { ChatMessage } from '../llm/types.js';
import type {
  DialogueParticipant,
  KnowledgeItem,
  Message,
  MessageId,
  Room,
} from '../store/types.js';
import { participantName } from './speaker.js';
import type { NpcParticipant } from './speaker.js';

export interface PromptInput {
  speaker: NpcParticipant;
  room: Pick<Room, 'setting'>;
  participants: readonly DialogueParticipant[];
  /** 이미 공개 범위, 기간 및 글자 수로 거른 항목. */
  knowledge: readonly KnowledgeItem[];
  history: readonly Message[];
  limits: Pick<DialogueConfig, 'historyCharBudget' | 'historyMaxMessages'>;
}

export interface DialoguePrompt {
  messages: [ChatMessage, ...ChatMessage[]];
  historyMessageIds: MessageId[];
  prompt_format: 'v1';
}

function buildSystemMessage(input: PromptInput): ChatMessage {
  const { speaker, room, participants, knowledge } = input;
  const { profile } = speaker.persona.version;
  const { name } = profile;
  const people = participants
    .filter(
      (participant) =>
        participant.persona_id !== speaker.persona_id && participant.left_at === null,
    )
    .map((participant) => {
      const otherSlug = participant.persona?.slug;
      const relationship = profile.relationships?.find(({ slug }) => slug === otherSlug);
      return `${participantName(participant)} — ${relationship?.description ?? '처음 보는 사람'}`;
    });

  const lines = [
    `당신은 역극 속 인물 "${name}"이다. 아래 설정대로 ${name}의 말과 행동만 쓴다.`,
    '',
    `[인물] ${profile.summary} / 지역: ${profile.region} / 소속: ${profile.affiliations.join(', ')}`,
    `[성격] ${profile.personality}`,
    `[말투] ${profile.speechStyle}`,
    `[배경] ${profile.background}`,
  ];
  if (profile.interests?.length) lines.push(`[관심사] ${profile.interests.join(', ')}`);
  if (profile.exampleLines?.length) {
    lines.push(`[말투 예시] ${profile.exampleLines.map((line) => `- ${line}`).join('\n')}`);
  }
  if (knowledge.length) lines.push(`[아는 것] ${knowledge.map(formatKnowledgeItem).join('\n')}`);
  lines.push(
    `[지금 상황] ${room.setting}`,
    people.length ? `[함께 있는 사람] ${people.join('\n')}` : '[함께 있는 사람]',
    '[규칙]',
    `- ${name}의 대사 한 번만 쓴다. 다른 사람의 대사나 반응을 쓰지 않는다`,
    `- 앞에 "${name}:" 같은 이름표를 붙이지 않는다`,
    '- 행동이나 표정은 *별표* 안에 짧게 쓴다',
    '- 설정과 [아는 것]에 없는 일은 아는 척하지 않는다',
    '- 1~3문장으로 짧게 말한다',
  );
  return { role: 'system', content: lines.join('\n') };
}

export function buildPrompt(input: PromptInput): DialoguePrompt {
  const { speaker, history, limits } = input;
  const participants = new Map(
    input.participants.map((participant) => [participant.id, participant]),
  );
  const newestFirst = history.toSorted((a, b) => (a.id > b.id ? -1 : Number(a.id < b.id)));
  const selected: ChatMessage[] = [];
  const ids: MessageId[] = [];
  let remaining = limits.historyCharBudget;
  for (const message of newestFirst) {
    if (ids.length >= limits.historyMaxMessages) break;
    const participant = participants.get(message.participant_id);
    if (!participant) throw new Error('히스토리 발화의 참여자를 찾을 수 없습니다.');

    const role = participant.persona_id === speaker.persona_id ? 'assistant' : 'user';
    const content =
      role === 'assistant'
        ? message.content
        : `${participantName(participant)}: ${message.content}`;
    const newer = selected.at(-1);
    const length = content.length + (role === 'user' && newer?.role === 'user' ? 1 : 0);
    if (length > remaining) break;
    remaining -= length;
    selected.push({ role, content });
    ids.push(message.id);
  }

  const dialogue: ChatMessage[] = [];
  for (const message of selected.reverse()) {
    const previous = dialogue.at(-1);
    if (previous?.role === 'user' && message.role === 'user') {
      previous.content += `\n${message.content}`;
    } else {
      dialogue.push(message);
    }
  }
  if (dialogue.at(-1)?.role === 'assistant') {
    dialogue.push({ role: 'user', content: '(이어서 말한다)' });
  }
  if (dialogue[0]?.role !== 'user') {
    dialogue.unshift({ role: 'user', content: '(대화가 시작된다)' });
  }

  return {
    messages: [buildSystemMessage(input), ...dialogue],
    historyMessageIds: ids.reverse(),
    prompt_format: 'v1',
  };
}
