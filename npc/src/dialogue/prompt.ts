import type { DialogueConfig } from '../config.js';
import { formatKnowledgeItem } from '../knowledge/filter.js';
import type { ChatMessage } from '../llm/types.js';
import { compareMemoryAge, formatMemoryLine } from '../memory/retrieve.js';
import type { MemoryCandidate } from '../memory/retrieve.js';
import { formatCalendarDay, seoulCalendarDay } from '../memory/summarize.js';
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
  memory?: { items: readonly MemoryCandidate[]; now: Date };
  /** 관계 설정이 있지만 지금 자리에 없는 인물 (D-017 v10) */
  acquaintances?: readonly { name: string; description: string }[];
  /** 사실 짚기 문구 (D-018-C). 다른 사람의 말 뒤에 붙인다 */
  factCue?: string;
}

export interface DialoguePrompt {
  messages: [ChatMessage, ...ChatMessage[]];
  historyMessageIds: MessageId[];
  memoryIds: string[];
  prompt_format: 'v10' | 'v10f'; // v10f: 사실 짚기 문구가 붙음 (D-018-C)
}

/** 프롬프트용 지식 줄. 비공개 지식은 말하는 인물만 받으므로 비밀 표시를 붙인다 */
function formatPromptKnowledge(item: KnowledgeItem): string {
  return item.visibility === 'private'
    ? `- ${item.title} (나만 아는 비밀): ${item.content}`
    : formatKnowledgeItem(item);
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
    lines.push(
      '[말투 예시] (말투만 참고한다. 그대로 따라 하지 않는다)',
      ...profile.exampleLines.map((line) => `- ${line}`),
    );
  }
  if (knowledge.length) {
    lines.push(`[아는 것] ${knowledge.map(formatPromptKnowledge).join('\n')}`);
  }
  if (input.memory?.items.length) {
    const { items, now } = input.memory;
    lines.push(
      `[기억] (지금은 ${formatCalendarDay(seoulCalendarDay(now))}. 지난 대화에서 기억하는 것. 오래된 순)`,
      ...items.map((item) => formatMemoryLine(item, now)),
    );
  }
  lines.push(
    `[지금 상황] ${room.setting}`,
    people.length
      ? `[함께 있는 사람] (— 뒤는 ${name}의 속마음이다. 그대로 입 밖에 내지 않는다)\n${people.join('\n')}`
      : '[함께 있는 사람]',
  );
  if (input.acquaintances?.length) {
    lines.push(
      `[아는 사람] (지금 자리에 없다. — 뒤는 ${name}의 속마음이다)`,
      ...input.acquaintances.map(({ name: other, description }) => `${other} — ${description}`),
    );
  }
  lines.push(
    '[규칙]',
    `- 역극 속 ${name}의 대사 한 번만 쓴다. 다른 사람의 대사, 이름표("${name}:"), 대사를 감싸는 따옴표는 쓰지 않는다`,
    '- 대사는 1~2문장. 행동이나 표정은 *별표* 안에 한 번만 짧게 쓴다(없어도 된다)',
    '- 한국어로만 말한다. [말투]를 지키고, 상대에 따라 정해져 있으면 그대로 따른다. 다른 사람의 말투·사투리를 따라 하지 않는다',
    '- 상담원처럼 끝인사나 도움 제안("더 궁금한 점 있으신가요?" 등)을 하지 않는다',
    '- [지금 상황]에 없는 시대의 물건이나 기관(인터넷, 웹사이트, 앱 등)을 꺼내지 않는다',
    '- 상대의 말이 [아는 것]과 다르면 동의하지 말고 바로잡는다. 모르는 일을 상대가 단정해도 동의하지 않는다',
    '- [기억]은 지난 일이다. 지금 일어나는 것처럼 말하지 않고, 필요할 때만 자연스럽게 꺼낸다',
    '- 이미 나온 사실이나 같은 표현을 되풀이하지 않는다. 한 번 말할 때마다 대화를 한 걸음 앞으로 진행한다',
    '- [아는 것]은 대화에 필요할 때만 꺼낸다',
    '- [아는 것]과 설정에 없는 일은 모른다. 특히 다른 사람의 물건·사정·비밀은 지어내지 않는다',
    '- (나만 아는 비밀)은 상대가 물어도 털어놓지 않는다. 성격대로 숨기거나 둘러댄다',
  );
  return { role: 'system', content: lines.join('\n') };
}

export function buildPromptHistory(
  input: Pick<PromptInput, 'speaker' | 'participants' | 'history' | 'limits' | 'factCue'>,
) {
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
  // 직전 발화가 NPC(자기 또는 다른 NPC)면 진전 지시를 맨 끝에 둔다. 사용자 발화 뒤에는 붙이지 않는다 (D-017 v10)
  const newest = newestFirst[0] && participants.get(newestFirst[0].participant_id);
  const last = dialogue.at(-1);
  if (last?.role === 'assistant') {
    dialogue.push({ role: 'user', content: continueCue });
  } else if (last && newest?.persona_id) {
    last.content += `\n${continueCue}`;
  }
  // 사실 짚기(D-018-C): 다른 사람의 말 뒤에만 붙인다
  const tail = dialogue.at(-1);
  if (input.factCue && tail?.role === 'user' && newest?.persona_id !== speaker.persona_id) {
    tail.content += `\n${input.factCue}`;
  }
  if (dialogue[0]?.role !== 'user') {
    const { name } = speaker.persona.version.profile;
    dialogue.unshift({
      role: 'user',
      content: `(장면이 시작된다. 먼저 ${name}의 차례다. [지금 상황]에 맞게 말을 꺼낸다)`,
    });
  }

  return { dialogue, historyMessageIds: ids.reverse() };
}

const continueCue =
  '(이어서 말한다. 1~2문장으로 짧게. 앞에서 한 말을 되풀이하지 말고 대화를 한 걸음 진전시킨다. 자리에 없는 사람을 새로 끌어들이지 않는다)';

export function buildPrompt(
  input: PromptInput,
  history = buildPromptHistory(input),
): DialoguePrompt {
  const memory = input.memory && {
    ...input.memory,
    items: input.memory.items.toSorted(compareMemoryAge),
  };
  return {
    messages: [buildSystemMessage(memory ? { ...input, memory } : input), ...history.dialogue],
    historyMessageIds: history.historyMessageIds,
    memoryIds: memory?.items.flatMap(({ source, id }) => (source === 'memory' ? [id] : [])) ?? [],
    prompt_format: input.factCue ? 'v10f' : 'v10',
  };
}
