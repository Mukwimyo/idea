import type { PersonaProfile, SceneState } from '../persona/types.js';
import type { Directive, KnowledgeItem, World } from '../store/types.js';

export const turnPromptVersions = ['turn-v1', 'turn-v2'] as const;
export type TurnPromptVersion = (typeof turnPromptVersions)[number];
export const TURN_PROMPT_VERSION: TurnPromptVersion = 'turn-v2';
export const TURN_PROMPT_FORMAT = 'turn';
/** 대사 후보 프롬프트 (D-032). turn-v2의 인물·말투 규칙에 후보 출력 형식을 얹는다. */
export const PICK_PROMPT_VERSION = 'pick-v2';

export interface HistoryLine {
  speaker: string;
  content: string;
  narration: boolean;
  /** 지금 차례인 인물이 한 말. */
  own?: boolean;
}

export interface TurnPromptInput {
  world: World | null;
  roomSetting: string;
  profile: PersonaProfile;
  sceneState: SceneState;
  knowledge: KnowledgeItem[];
  directives: Directive[];
  lastSceneNote: string | null;
  history: HistoryLine[];
  plannedLines: number;
  /** 기본은 TURN_PROMPT_VERSION. */
  version?: TurnPromptVersion;
  /** turn-v2: 한 줄 목표 글자 수 (D-027 1). */
  targetChars?: number;
  /** 있으면 한 차례 대신 서로 다른 후보 여러 개를 쓰게 한다 (D-032). turn-v2 규칙을 쓴다. */
  candidates?: CandidateRequest;
}

export interface CandidateRequest {
  /** 후보마다 줄 수. 길이가 곧 후보 수다. */
  lineCounts: number[];
  /** 이번 후보에만 주는 지시. */
  note?: string;
  /** 이미 보여 준 후보들. 되풀이하지 않게 한다. */
  avoid?: string[][];
}

/** 사람의 최근 대사 길이로 한 줄 목표 글자 수를 정한다 (D-027 1). */
export function targetLineChars(humanLines: string[]): number {
  const lengths = humanLines
    .slice(-6)
    .map((line) => [...line.trim()].length)
    .filter((length) => length > 0)
    .sort((a, b) => a - b);
  if (lengths.length === 0) return 40;
  const middle = Math.floor(lengths.length / 2);
  const median =
    lengths.length % 2 ? lengths[middle]! : (lengths[middle - 1]! + lengths[middle]!) / 2;
  return Math.min(80, Math.max(20, Math.round(median * 1.5)));
}

/** 형식 검사의 한 줄 상한 (D-027 1). */
export function maxLineChars(targetChars: number): number {
  return Math.min(150, Math.max(60, Math.round(targetChars * 2.5)));
}

const formatV1 = (plannedLines: number) => [
  `- 이번 차례는 정확히 ${plannedLines}줄이다. 같은 생각을 잘게 쪼갠 줄은 하나로 센다. 줄은 숨 고르기·화제·감정이 바뀔 때만 나눈다.`,
  '- 행동은 괄호로 쓴다: (공구를 내려놓으며). 별표·따옴표는 쓰지 않는다.',
  '- 말을 끝맺으면 마침표, 흐려지면 말줄임표. 모든 줄을 같은 부호로 끝내지 않는다. 침묵은 "......" 한 줄로 쓸 수 있다.',
  '- 이름표("이름:")를 붙이지 않는다. 직전 차례의 표현·말버릇·호칭을 되풀이하지 않는다.',
  '- 차례 끝을 되묻기로 마무리하는 버릇을 피한다. 인물의 목표가 있으면 스스로 화제를 꺼내거나 밀고 나간다.',
  '- 상태(피곤함·기분)는 설명하지 말고 행동과 말투로 드러낸다.',
  '- 설정에 없는 사실은 지어내지 않는다. 모르면 모른다고 하거나 흐릿하게 둔다.',
];

/** 후보마다 정해진 줄 수만큼 칸을 그려 준다. 말로만 시키면 1줄 후보도 2줄로 쓴다. */
const candidateExample = ({ lineCounts }: CandidateRequest) =>
  `{"candidates": [${lineCounts
    .map(
      (count) =>
        `{"stance": "태도", "lines": [${Array(count).fill('"줄"').join(', ')}], "scene_note": "속마음 메모", "state_suggestion": null}`,
    )
    .join(
      ', ',
    )}]}\nlines의 줄 수는 위 모양과 똑같이 맞춘다. state_suggestion은 null 또는 {"mood": "...", "fatigue": 1~5, "reveal_stage": 정수}.`;

const candidateRules = ({ lineCounts }: CandidateRequest) => [
  `- 같은 순간에 할 수 있는 이번 차례의 후보를 ${lineCounts.length}개 쓴다. 후보는 이어지는 대사가 아니라 서로 바꿔 쓸 수 있는 대안이다. 사람이 하나만 고른다.`,
  '- 후보끼리 태도가 뚜렷이 달라야 한다(예: 받아주기, 밀어내기, 화제 돌리기). 말만 바꾼 같은 반응은 안 된다. 다만 모두 이 인물이 실제로 할 법한 말이어야 한다.',
  '- stance에는 그 태도를 2~8자로 적는다.',
];

const linesRule = (plannedLines: number, candidates?: CandidateRequest) =>
  candidates
    ? `- 줄 수: ${candidates.lineCounts.map((count, index) => `후보 ${index + 1}은 ${count}줄`).join(', ')}. 같은 생각을 잘게 쪼갠 줄은 하나로 센다. 줄은 숨 고르기·화제·감정이 바뀔 때만 나눈다.`
    : `- 이번 차례는 정확히 ${plannedLines}줄이다. 같은 생각을 잘게 쪼갠 줄은 하나로 센다. 줄은 숨 고르기·화제·감정이 바뀔 때만 나눈다.`;

const formatV2 = (plannedLines: number, targetChars: number, candidates?: CandidateRequest) => [
  '- 인물의 말투 설정을 무엇보다 먼저 지킨다. 말투에 적힌 습관(비유·호칭·말끝)이 대사에 실제로 묻어나야 한다.',
  candidates &&
    '- 다만 비유처럼 눈에 띄는 습관은 후보 전체를 통틀어 한 번만 쓰고, 나머지 후보는 평범한 말로 성격을 드러낸다. 최근 대화에서 이미 썼으면 쓰지 않아도 된다.',
  linesRule(plannedLines, candidates),
  `- 메신저 채팅이다. 한 줄은 ${targetChars}자 안팎으로 짧게 쓴다. 상대가 짧게 말하면 짧게 받는다.`,
  '- 대부분의 차례는 행동 묘사 없이 말만으로 충분하다. 행동은 말로는 안 되는 순간에만, 한 차례에 많아야 한 줄, 괄호로 짧게: (공구를 내려놓으며). 줄을 행동으로 시작하는 버릇을 만들지 않는다. 별표·따옴표는 쓰지 않는다.',
  '- 말을 끝맺으면 마침표, 흐려지면 말줄임표. 말줄임표를 버릇처럼 붙이지 않는다. 침묵은 "......" 한 줄로 쓸 수 있다.',
  '- 이름표("이름:")를 붙이지 않는다. 최근 차례에 쓴 표현·화제·소품을 되풀이하지 않는다. 상대가 다른 화제를 꺼내면 그쪽을 따라간다.',
  '- 차례 끝을 되묻기로 마무리하는 버릇을 피한다.',
  '- 상태(피곤함·기분)는 설명하지 말고 말투로 드러낸다.',
  '- "아는 것"은 상대가 묻거나 상황이 꼭 필요로 할 때만 꺼낸다. 지식을 쓰려고 대사를 만들지 않는다.',
  '- 설정에 없는 사실은 지어내지 않는다. 모르면 모른다고 하거나 흐릿하게 둔다.',
];

const traitLabels: Record<string, [string, string]> = {
  initiative: ['주도성', '1=묻는 말에만 답함, 5=먼저 화제를 꺼냄'],
  stubbornness: ['고집', '1=쉽게 따름, 5=목표를 쉽게 놓지 않음'],
  talkativeness: ['말 수', '1=과묵, 5=수다'],
  silence: ['침묵 빈도', '1=거의 없음, 5=자주 말을 멈춤'],
  wariness: ['경계심', '1=쉽게 터놓음, 5=쉽게 안 믿음'],
  expressiveness: ['감정 노출', '1=감춤, 5=그대로 드러냄'],
};

function section(title: string, body: string): string {
  return body.trim() ? `## ${title}\n${body.trim()}` : '';
}

function list(items: (string | undefined | false)[]): string {
  return items.filter(Boolean).join('\n');
}

/**
 * 차례 생성 프롬프트. turn-v1(D-026 4-4)은 D-020·D-021·D-024 교훈을 형식 지시에 담았고,
 * turn-v2(D-027)는 실측한 버릇(행동 머리말·긴 줄·소재 반복·지식 끼워 넣기)을 고친다.
 */
export function buildTurnPrompt(input: TurnPromptInput): { system: string; user: string } {
  const { profile, sceneState } = input;
  const { candidates } = input;
  const v2 = candidates !== undefined || (input.version ?? TURN_PROMPT_VERSION) === 'turn-v2';
  const targetChars = input.targetChars ?? 40;
  const continuing = input.history.at(-1)?.own === true;
  const name = profile.name;
  const traits = Object.entries(profile.traits ?? {})
    .map(([key, value]) => {
      const [label, scale] = traitLabels[key]!;
      return `- ${label} ${value}/5 (${scale})`;
    })
    .join('\n');
  const revealStage = sceneState.reveal_stage ?? 0;
  const reveal = (profile.revealStages ?? [])
    .map((stage, index) =>
      index < revealStage ? `- (이미 드러남) ${stage}` : `- (아직 숨김) ${stage}`,
    )
    .join('\n');

  const system = [
    `너는 메신저형 실시간 역극에서 "${name}" 한 사람만 연기한다. 다른 참여자의 대사·행동·생각은 절대 쓰지 않는다.`,
    section(
      '형식',
      list(
        v2 ? formatV2(input.plannedLines, targetChars, candidates) : formatV1(input.plannedLines),
      ),
    ),
    candidates && section('후보', list(candidateRules(candidates))),
    section(
      '출력',
      [
        'JSON 객체 하나만 출력한다. 다른 말은 쓰지 않는다.',
        v2
          ? `${candidates ? candidateExample(candidates) : '{"lines": ["줄", ...], "scene_note": "속마음 메모", "state_suggestion": {"mood": "...", "fatigue": 1~5, "reveal_stage": 정수} 또는 null}'}\nscene_note는 비우지 않는다. 참여자에게 안 보이는 속마음 한두 문장이다: 지금 상대를 어떻게 보는지, 무엇을 숨기거나 신경 쓰는지. "다음에 ~로 넘어간다" 같은 화제 계획은 쓰지 않는다.`
          : '{"lines": ["줄", ...], "scene_note": "다음 흐름과 속마음 메모(참여자에게 안 보임)", "state_suggestion": {"mood": "...", "fatigue": 1~5, "reveal_stage": 정수} 또는 null}',
        'state_suggestion은 이번 차례로 상태가 바뀌었을 때만 채운다. 속 공개 단계는 계기(신뢰가 쌓임, 추궁, 실수)가 있을 때만 하나 올린다.',
      ].join('\n'),
    ),
  ]
    .filter(Boolean)
    .join('\n\n');

  const user = [
    input.world &&
      section(
        '세계관',
        `${input.world.name}${input.world.description ? `\n${input.world.description}` : ''}`,
      ),
    section('이 방의 설정', input.roomSetting),
    section(
      `인물: ${name}`,
      list([
        `- 소개: ${profile.summary}`,
        `- 지역·소속: ${profile.region} / ${profile.affiliations.join(', ') || '없음'}`,
        `- 성격: ${profile.personality}`,
        `- 말투: ${profile.speechStyle}`,
        `- 배경: ${profile.background}`,
        profile.aliases?.length ? `- 다른 이름: ${profile.aliases.join(', ')}` : false,
        profile.relationships?.length
          ? `- 관계:\n${profile.relationships.map((row) => `  - ${row.slug}: ${row.description}`).join('\n')}`
          : false,
        profile.goal && `- 장면 밖 목표: ${profile.goal}`,
        profile.surface && `- 겉: ${profile.surface}`,
        profile.inner && `- 속: ${profile.inner}`,
        profile.flaw && `- 결점: ${profile.flaw}`,
      ]),
    ),
    section('성격값', traits),
    section('속을 드러내는 순서', reveal),
    section(
      '지금 상태',
      list([
        sceneState.mood && `- 기분: ${sceneState.mood}`,
        sceneState.fatigue !== undefined && `- 피로: ${sceneState.fatigue}/5`,
        sceneState.note && `- 메모: ${sceneState.note}`,
      ]),
    ),
    section(
      '아는 것',
      input.knowledge.map((item) => `- ${item.title}: ${item.content}`).join('\n'),
    ),
    section(
      '연출 지시 (참여자 몰래 받은 것. 대사로 드러내지 말고 몇 차례 안에 자연스러운 계기를 만들어 따른다)',
      input.directives.map((row) => `- ${row.content}`).join('\n'),
    ),
    section(
      v2
        ? '지난 차례의 속마음 메모 (참고만 한다. 상대가 다른 데로 가면 버린다)'
        : '지난 차례의 연출 메모',
      input.lastSceneNote ?? '',
    ),
    section(
      '최근 대화 (오래된 것부터)',
      input.history
        .map((line) =>
          line.narration ? `[지문] ${line.content}` : `${line.speaker}: ${line.content}`,
        )
        .join('\n') || '(아직 대화가 없다. 장면을 연다.)',
    ),
    candidates?.avoid?.length &&
      section(
        '이미 보여 준 후보 (고르지 않았다. 표현과 태도를 되풀이하지 않는다)',
        candidates.avoid.map((lines) => `- ${lines.join(' / ')}`).join('\n'),
      ),
    candidates?.note?.trim() &&
      section('이번 후보에만 주는 지시 (가장 먼저 따른다)', candidates.note),
    candidates
      ? `이제 ${name}의 차례다. ${
          continuing
            ? `마지막 말은 ${name} 자신이 했고 상대는 아직 답하지 않았다. 상대가 답했거나 승낙한 것처럼 쓰지 않고, 자기가 한 말에 스스로 답하지도 않는다. 자기 말에 덧붙이거나, 대답을 기다리다 반응하거나, 다른 말을 꺼내는`
            : '마지막 말에 반응하는'
        } 후보 ${candidates.lineCounts.length}개를, 줄마다 ${targetChars}자 안팎으로 JSON으로 출력한다.${
          candidates.avoid?.length ? ' 이미 보여 준 후보와는 내용도 태도도 다르게 쓴다.' : ''
        }`
      : v2
        ? `이제 ${name}의 차례다. 마지막 말에 반응해 ${input.plannedLines}줄, 줄마다 ${targetChars}자 안팎으로 JSON을 출력한다.`
        : `이제 ${name}의 차례다. ${input.plannedLines}줄로 JSON을 출력한다.`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return { system, user };
}
