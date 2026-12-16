import type { PersonaProfile, SceneState } from '../persona/types.js';
import type { Directive, KnowledgeItem, World } from '../store/types.js';

export const TURN_PROMPT_VERSION = 'turn-v1';
export const TURN_PROMPT_FORMAT = 'turn';

export interface HistoryLine {
  speaker: string;
  content: string;
  narration: boolean;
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
}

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

/** 차례 생성 프롬프트 turn-v1 (D-026 4-4). D-020·D-021·D-024 교훈을 형식 지시에 담는다. */
export function buildTurnPrompt(input: TurnPromptInput): { system: string; user: string } {
  const { profile, sceneState } = input;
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
      list([
        `- 이번 차례는 정확히 ${input.plannedLines}줄이다. 같은 생각을 잘게 쪼갠 줄은 하나로 센다. 줄은 숨 고르기·화제·감정이 바뀔 때만 나눈다.`,
        '- 행동은 괄호로 쓴다: (공구를 내려놓으며). 별표·따옴표는 쓰지 않는다.',
        '- 말을 끝맺으면 마침표, 흐려지면 말줄임표. 모든 줄을 같은 부호로 끝내지 않는다. 침묵은 "......" 한 줄로 쓸 수 있다.',
        '- 이름표("이름:")를 붙이지 않는다. 직전 차례의 표현·말버릇·호칭을 되풀이하지 않는다.',
        '- 차례 끝을 되묻기로 마무리하는 버릇을 피한다. 인물의 목표가 있으면 스스로 화제를 꺼내거나 밀고 나간다.',
        '- 상태(피곤함·기분)는 설명하지 말고 행동과 말투로 드러낸다.',
        '- 설정에 없는 사실은 지어내지 않는다. 모르면 모른다고 하거나 흐릿하게 둔다.',
      ]),
    ),
    section(
      '출력',
      [
        'JSON 객체 하나만 출력한다. 다른 말은 쓰지 않는다.',
        '{"lines": ["줄", ...], "scene_note": "다음 흐름과 속마음 메모(참여자에게 안 보임)", "state_suggestion": {"mood": "...", "fatigue": 1~5, "reveal_stage": 정수} 또는 null}',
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
    section('지난 차례의 연출 메모', input.lastSceneNote ?? ''),
    section(
      '최근 대화 (오래된 것부터)',
      input.history
        .map((line) =>
          line.narration ? `[지문] ${line.content}` : `${line.speaker}: ${line.content}`,
        )
        .join('\n') || '(아직 대화가 없다. 장면을 연다.)',
    ),
    `이제 ${name}의 차례다. ${input.plannedLines}줄로 JSON을 출력한다.`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return { system, user };
}
