export type PersonaTier = 'extra' | 'major';

/** 1~5 정수 성격값 (D-021 결정 5, D-026 3). */
export interface PersonaTraits {
  initiative?: number;
  stubbornness?: number;
  talkativeness?: number;
  silence?: number;
  wariness?: number;
  expressiveness?: number;
}

export const traitKeys = [
  'initiative',
  'stubbornness',
  'talkativeness',
  'silence',
  'wariness',
  'expressiveness',
] as const satisfies readonly (keyof PersonaTraits)[];

export interface PersonaProfile {
  name: string;
  aliases?: string[];
  summary: string;
  region: string;
  affiliations: string[];
  personality: string;
  /** 말투 설명. D-026의 `voice` 칸은 이 칸으로 대신한다. */
  speechStyle: string;
  background: string;
  interests?: string[];
  relationships?: { slug: string; description: string }[];
  exampleLines?: string[];
  tier?: PersonaTier;
  goal?: string;
  surface?: string;
  inner?: string;
  flaw?: string;
  revealStages?: string[];
  traits?: PersonaTraits;
}

/** 방별 상태값 (D-026 3). */
export interface SceneState {
  mood?: string;
  fatigue?: number;
  reveal_stage?: number;
  note?: string;
}
