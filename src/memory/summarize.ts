import { participantName } from '../dialogue/speaker.js';
import type { NpcParticipant } from '../dialogue/speaker.js';
import type { ChatMessage } from '../llm/types.js';
import type { DialogueParticipant, Message, Room } from '../store/types.js';
import { compareTimestamps } from './timestamp.js';
import type { NewMemory } from './types.js';

export const MEMORY_PROMPT_FORMAT = 'm1';

export function includesMessage(participant: DialogueParticipant, message: Message): boolean {
  return (
    compareTimestamps(message.created_at, participant.joined_at) >= 0 &&
    (participant.left_at === null ||
      compareTimestamps(message.created_at, participant.left_at) <= 0)
  );
}

export function buildSummaryPrompt(
  speaker: NpcParticipant,
  room: Pick<Room, 'setting'>,
  messages: readonly Message[],
  participants: readonly DialogueParticipant[],
  maxPerChunk: number,
): ChatMessage[] {
  const { name, summary, personality } = speaker.persona.version.profile;
  const names = new Map(
    participants.map((participant) => [participant.id, participantName(participant)]),
  );
  return [
    {
      role: 'system',
      content: `너는 "${name}"의 기억을 정리한다. 아래 대화에서 ${name}이 나중에 기억할 만한 일을 ${name}의 시점으로 적는다.`,
    },
    {
      role: 'user',
      content: [
        `[${name}] ${summary} / 성격: ${personality}`,
        `[상황] ${room.setting}`,
        '[대화]',
        ...messages.map(
          ({ participant_id, content }) => `${names.get(participant_id)}: ${content}`,
        ),
        '',
        '[적는 법]',
        '- 한 줄에 기억 하나. 형식: 중요도(1~5) | 관련 인물(쉼표로) | 내용',
        `- 내용은 "${name}은 ~했다" 대신 "~했다", "~라고 들었다"처럼 한 문장으로 쓴다`,
        '- 대화에 실제로 나온 일만 적는다. 추측하거나 덧붙이지 않는다',
        '- 인사, 맞장구처럼 기억할 것이 없으면 "없음"만 쓴다',
        `- 최대 ${maxPerChunk}줄`,
      ].join('\n'),
    },
  ];
}

type SummaryItem = Pick<NewMemory, 'importance' | 'about' | 'content'>;

export function parseSummary(
  raw: string,
  participants: readonly DialogueParticipant[],
  maxPerChunk: number,
): { items: SummaryItem[]; malformed: boolean } {
  const idsByName = new Map<string, string | null>();
  for (const participant of participants) {
    const id = participant.persona === null ? participant.user_name : participant.persona.slug;
    const names = [
      id,
      participantName(participant),
      ...(participant.persona?.version.profile.aliases ?? []),
    ];
    for (const name of names) {
      const key = name.trim();
      if (key) idsByName.set(key, idsByName.has(key) && idsByName.get(key) !== id ? null : id);
    }
  }
  const items: SummaryItem[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (items.length >= maxPerChunk) break;
    const match = line.match(/^\s*[-*]?\s*([1-5])\s*\|\s*([^|]*)\|\s*(.+)$/);
    if (!match) continue;
    const [, importance, names = '', rawContent = ''] = match;
    const content = rawContent.trim();
    if (!content) continue;
    const about = new Set<string>();
    for (const name of names.split(',')) {
      const id = idsByName.get(name.trim());
      if (id != null) about.add(id);
    }
    items.push({ importance: Number(importance), about: [...about], content });
  }
  return { items, malformed: items.length === 0 && raw.trim() !== '없음' };
}
