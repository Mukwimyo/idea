import { participantName } from '../dialogue/speaker.js';
import type { NpcParticipant } from '../dialogue/speaker.js';
import type { ChatMessage } from '../llm/types.js';
import type { DialogueParticipant, Message, Room } from '../store/types.js';
import { compareTimestamps } from './timestamp.js';
import type { NewMemory } from './types.js';

export const MEMORY_PROMPT_FORMAT = 'm3';

const SMALL_TALK_WORDS = new Set([
  '안녕',
  '안녕하세요',
  '안녕하십니까',
  '반가워',
  '반가워요',
  '반갑습니다',
  '네',
  '예',
  '응',
  '어',
  '음',
  '아',
  '오',
  '하하',
  '그래',
  '그래요',
  '그렇군요',
  '그렇구나',
  '맞아',
  '맞아요',
  '좋아',
  '좋아요',
  '알겠어',
  '알겠어요',
  '알겠습니다',
  '고마워',
  '고마워요',
  '고맙습니다',
  '감사합니다',
  '그럼',
  '이만',
  '가볼게',
  '가볼게요',
  '가보겠습니다',
  '잘',
  '가',
  '가요',
  '가세요',
  '안녕히',
  '계세요',
  '또',
  '봐',
  '봐요',
  '뵐게요',
  '뵙겠습니다',
  '다음에',
  '나중에',
]);

const timeZone = 'Asia/Seoul';
const calendarDate = new Intl.DateTimeFormat('en', {
  timeZone,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});
const shortDate = new Intl.DateTimeFormat('ko', { month: 'long', day: 'numeric', timeZone: 'UTC' });
export const calendarDayMs = 24 * 60 * 60 * 1000;

export function seoulCalendarDay(date: Date): Date {
  const parts = calendarDate.formatToParts(date);
  const number = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  // 서울의 날짜를 UTC 자정으로 나타내 날짜 차이와 날짜 이동에 사용한다.
  return new Date(Date.UTC(number('year'), number('month') - 1, number('day')));
}

export function formatCalendarDay(day: Date): string {
  return shortDate.format(day);
}

const relativeDays = new Map([
  ['그저께', -2],
  ['그제', -2],
  ['어제', -1],
  ['오늘', 0],
  ['내일', 1],
  ['모레', 2],
  ['글피', 3],
]);

function resolveRelativeDates(content: string, day: Date): string {
  return content.replace(
    // 조사가 붙은 경우("내일은", "오늘의")도 바꾸고, "오늘날"처럼 다른 낱말의 일부는 두지 않는다.
    /(?<!\p{Script=Hangul})(그저께|그제|어제|오늘|내일|모레|글피)(?=(?:은|는|이|의|에|에는|도|만|까지|부터|처럼)?(?!\p{Script=Hangul}))/gu,
    (word) => formatCalendarDay(new Date(day.getTime() + relativeDays.get(word)! * calendarDayMs)),
  );
}

export function includesMessage(participant: DialogueParticipant, message: Message): boolean {
  return (
    compareTimestamps(message.created_at, participant.joined_at) >= 0 &&
    (participant.left_at === null ||
      compareTimestamps(message.created_at, participant.left_at) <= 0)
  );
}

export function isSmallTalkOnly(messages: readonly Pick<Message, 'content'>[]): boolean {
  return messages.every(({ content }) => {
    const words = content
      .replace(/[\p{P}\p{S}]/gu, ' ')
      .trim()
      .split(/\s+/u);
    return words.every((word) => word === '' || SMALL_TALK_WORDS.has(word));
  });
}

export function buildSummaryPrompt(
  speaker: NpcParticipant,
  room: Pick<Room, 'setting'>,
  messages: readonly Message[],
  participants: readonly DialogueParticipant[],
): ChatMessage[] {
  const { name, summary, personality } = speaker.persona.version.profile;
  const names = new Map(
    participants.map((participant) => [participant.id, participantName(participant)]),
  );
  return [
    {
      role: 'system',
      content: `너는 "${name}"의 기억을 정리한다. 아래 대화에서 ${name}이 나중에 기억할 만한 일을 적는다.`,
    },
    {
      role: 'user',
      content: [
        '[적는 법]',
        '- 꼭 기억할 일만, 보통 0~3줄. 한 줄에 기억 하나. 형식: 관련 인물 | 내용 (인물이 여럿이면 쉼표로 구분)',
        '- 누가 했는지 이름을 넣어 한 문장으로 쓴다',
        '- 오늘·내일·모레·어제 같은 말은 대화에 나온 그대로 쓴다. 날짜로 바꾸지 않는다',
        '- 대화에 실제로 나온 일만 적는다. 추측하거나 덧붙이지 않는다',
        '- 인사, 맞장구처럼 기억할 것이 없으면 "없음"만 쓴다',
        '',
        '[예시 1]',
        '다온: 내일 원고를 가져올게.',
        '유라: 그래, 그때 같이 읽자.',
        '[예시 출력]',
        '다온, 유라 | 다온은 내일 원고를 가져와 유라와 함께 읽기로 했다.',
        '',
        '[예시 2]',
        '가람: 안녕.',
        '라온: 안녕.',
        '[예시 출력]',
        '없음',
        '',
        `[${name}] ${summary} / 성격: ${personality}`,
        `[상황] ${room.setting}`,
        '[대화]',
        ...messages.map(
          ({ participant_id, content }) => `${names.get(participant_id)}: ${content}`,
        ),
      ].join('\n'),
    },
  ];
}

type SummaryItem = Pick<NewMemory, 'about' | 'content'>;

export function parseSummary(
  raw: string,
  participants: readonly DialogueParticipant[],
  maxPerChunk: number,
  lastMessageDate: Date,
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
  const day = seoulCalendarDay(lastMessageDate);
  let hasNone = false;
  for (const line of raw.split(/\r?\n/)) {
    if (items.length >= maxPerChunk) break;
    const stripped = line.trim().replace(/^(?:[-*]\s*|\d+[.)|]\s*)+/, '');
    if (stripped.replace(/^[\s.]+|[\s.]+$/g, '') === '없음') hasNone = true;
    if (!/^[^|]*\|\s*(.+)$/.test(stripped)) continue;
    const [names = '', rawContent = ''] = stripped.split('|').slice(-2);
    const content = rawContent.trim();
    if (!content) continue;
    const about = new Set<string>();
    for (const name of names.split(',')) {
      const id = idsByName.get(name.trim());
      if (id != null) about.add(id);
    }
    items.push({ about: [...about], content: resolveRelativeDates(content, day) });
  }
  return { items, malformed: items.length === 0 && !hasNone };
}
