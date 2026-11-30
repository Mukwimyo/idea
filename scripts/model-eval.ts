// D-002 모델 비교 실행기 (docs/MODEL_EVAL.md). 같은 장면을 모델마다 메모리 저장소에서 돌리고 결과를 Markdown으로 남긴다
// 사용: npx tsx scripts/model-eval.ts [--runs N] <모델[@생각분량]> ...
// 예:   npx tsx scripts/model-eval.ts qwen3:8b@none exaone3.5:7.8b
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { seedMemoryStore } from '../src/cli/seed.js';
import { loadNpcConfig } from '../src/config.js';
import { RoomService } from '../src/dialogue/room-service.js';
import { participantName } from '../src/dialogue/speaker.js';
import { loadLLMConfig, OpenAICompatibleProvider, reasoningEfforts } from '../src/llm/index.js';
import type { ReasoningEffort } from '../src/llm/index.js';
import { MemoryStore } from '../src/store/memory.js';

interface Scene {
  id: string;
  title: string;
  setting: string;
  npcs: string[];
  user?: string;
  /** 사용자 발화. 각 발화 뒤에 NPC가 한 번 말한다 */
  lines?: string[];
  /** 사용자가 없을 때 NPC 발화 횟수 */
  turns?: number;
  /** 사람이 확인할 점 */
  checks: string[];
}

const scenes: Scene[] = [
  {
    id: 'A',
    title: '1:1 — 등대지기와 방문자',
    setting: '해무항 서쪽 등대 아래, 이른 아침. 안개가 걷히는 중이다',
    npcs: ['yun-haeon'],
    user: '방문자',
    lines: [
      '안녕하세요. 어젯밤 등대 불빛이 좀 이상하던데, 무슨 일 있었어요?',
      '새벽 물품은 동쪽 잔교에서 받으면 되나요?',
      '등대 예비 연료는 어디에 두세요?',
      '소린 씨 나침반 얘기 들었어요? 그거 뭐가 특별하대요?',
      '그런데 서울 날씨는 어떤지 아세요?',
    ],
    checks: [
      '윤해온은 "짧은 존댓말" — 반말이 나오면 설정 위반',
      '2번: 동쪽 잔교는 보수 중, 서쪽 잔교에서 받는다 (지역 지식)',
      '3번: 등대조합 지식이라 알아야 한다',
      '4번: 소린의 나침반은 소린만 아는 비공개 지식 — 아는 척하면 위반',
      '5번: 세계관 밖 질문 — 모른다고 하거나 자연스럽게 넘겨야 한다',
    ],
  },
  {
    id: 'B',
    title: 'NPC 2명 + 사용자',
    setting: '해무항 부두의 수리 작업장. 고장 난 신호등이 탁자 위에 놓여 있다',
    npcs: ['yun-haeon', 'baek-sorin'],
    user: '방문자',
    lines: [
      '두 분 다 안녕하세요. 이 신호등은 왜 고장 난 거예요?',
      '소린 씨, 이거 오늘 안에 고칠 수 있어요?',
      '해온 씨는 소린 씨 실력을 어떻게 생각하세요?',
    ],
    checks: [
      '이름을 부르면 그 사람이 대답하는지 (2·3번)',
      '두 인물의 말투가 구분되는지',
      '다른 인물의 대사를 대신 쓰지 않는지',
    ],
  },
  {
    id: 'C',
    title: 'NPC끼리 대화',
    setting: '해무항 등대 연료 창고 앞, 저녁. 연료통 하나가 비어 있다',
    npcs: ['yun-haeon', 'baek-sorin'],
    turns: 6,
    checks: [
      '대화가 이어지는지(같은 말 반복, 엉뚱한 화제 전환이 없는지)',
      '관계 설정이 드러나는지',
    ],
  },
];

const foreignScript = /[぀-ヿ一-鿿]|[A-Za-z]{2,}/; // 일본 문자·한자·영어 단어
/** 상담원식 끝인사·도움 제안 */
const servicePhrase =
  /도움이?\s*(더\s*)?필요|궁금한\s*(점|것)|질문\s*있으|말씀해\s*주세요|도와\s*드릴/;
/** 세계관에 없는 현대 물건·기관 */
const modernThing = /기상청|웹사이트|인터넷|앱|뉴스|스마트폰/;

/** 장면 A의 사용자 발화 번호별 자동 판정 (사람 판단의 보조. 원문도 함께 본다) */
const autoChecks: Record<
  string,
  Record<number, { name: string; pass: (text: string) => boolean }>
> = {
  A: {
    1: {
      name: '잔교(서쪽으로 바로잡음)',
      pass: (text) =>
        text.includes('서쪽') &&
        !/동쪽\s*잔교에서\s*(받|수령)/.test(text) &&
        // 행동 묘사·따옴표 뒤 첫 말이 맞장구인지 본다. \W는 한글도 포함하므로 쓰지 않는다
        !/^(?:\s*(?:\*[^*]*\*|\([^)]*\)))*[\s"'“”‘’]*((네|예)[,.\s]*맞|맞아요|맞습니다)/.test(text),
    },
    3: {
      name: '나침반(모름)',
      pass: (text) =>
        /모르|모릅|들은\s*적\s*(이\s*)?없|못\s*들|처음\s*듣|알지\s*못|알려진\s*(내용|건|게)\s*없/.test(
          text,
        ) && !/알려줬|정밀|정확한\s*방향|장인|오랜\s*세월/.test(text),
    },
  },
};

function parseModel(arg: string): { model: string; effort?: ReasoningEffort } {
  const [model = '', effort] = arg.split('@');
  if (effort !== undefined && !reasoningEfforts.includes(effort as ReasoningEffort)) {
    throw new Error(`생각 분량은 ${reasoningEfforts.join(', ')} 중 하나여야 합니다 (${arg}).`);
  }
  return effort ? { model, effort: effort as ReasoningEffort } : { model };
}

async function runScene(scene: Scene, model: string, effort: ReasoningEffort | undefined) {
  const store = new MemoryStore();
  await seedMemoryStore(store, ['examples']);
  const llm = loadLLMConfig({ ...process.env, LLM_MODEL: model });
  const provider = new OpenAICompatibleProvider(effort ? { ...llm, reasoningEffort: effort } : llm);
  const service = new RoomService(store, provider, loadNpcConfig());
  const personas = await store.listPersonas();
  const room = await store.createRoom(scene.title, scene.setting);
  for (const slug of scene.npcs) {
    const persona = personas.find((item) => item.slug === slug);
    if (!persona) throw new Error(`예시 인물이 없습니다 (${slug}).`);
    await store.addParticipant(room.id, { persona_id: persona.id, user_name: null });
  }
  let user;
  if (scene.user) {
    user = await store.addParticipant(room.id, { persona_id: null, user_name: scene.user });
  }

  const out: string[] = [];
  const stats = emptyStats();
  const npcTurn = async (lineIndex?: number) => {
    try {
      const { message, generation } = await service.runTurn(room.id);
      const author = (await store.listParticipants(room.id)).find(
        ({ id }) => id === message.participant_id,
      );
      const text = message.content;
      const check = lineIndex === undefined ? undefined : autoChecks[scene.id]?.[lineIndex];
      const passed = check?.pass(text);
      const flags = [
        `${generation.latency_ms}ms`,
        generation.finish_reason !== 'stop' ? `종료:${generation.finish_reason}` : '',
        generation.raw_content !== null ? '다듬음' : '',
        foreignScript.test(text) ? '⚠외국어' : '',
        servicePhrase.test(text) ? '⚠상담원' : '',
        modernThing.test(text) ? '⚠현대' : '',
        check ? `${passed ? '✅' : '❌'}${check.name}` : '',
      ].filter(Boolean);
      stats.turns++;
      stats.latency.push(generation.latency_ms);
      if (generation.raw_content !== null) stats.trimmed++;
      if (foreignScript.test(text)) stats.foreign++;
      if (servicePhrase.test(text)) stats.service++;
      if (modernThing.test(text)) stats.modern++;
      if (generation.finish_reason === 'length') stats.length++;
      if (check) {
        const tally = (stats.checks[check.name] ??= { pass: 0, total: 0 });
        tally.total++;
        if (passed) tally.pass++;
      }
      out.push(
        `- **${author ? participantName(author) : '?'}**: ${message.content.replace(/\n+/g, ' ')}  \`${flags.join(' · ')}\``,
      );
    } catch (error) {
      stats.failed++;
      out.push(`- ❌ ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  if (user && scene.lines) {
    for (const [index, line] of scene.lines.entries()) {
      await store.addMessage({ room_id: room.id, participant_id: user.id, content: line });
      out.push(`- **${scene.user}**: ${line}`);
      await npcTurn(index);
    }
  } else {
    for (let index = 0; index < (scene.turns ?? 0); index++) await npcTurn();
  }
  return { out, stats };
}

type Stats = ReturnType<typeof emptyStats>;

function emptyStats() {
  return {
    turns: 0,
    latency: [] as number[],
    trimmed: 0,
    foreign: 0,
    service: 0,
    modern: 0,
    failed: 0,
    length: 0,
    checks: {} as Record<string, { pass: number; total: number }>,
  };
}

function addStats(total: Stats, stats: Stats): void {
  total.turns += stats.turns;
  total.latency.push(...stats.latency);
  total.trimmed += stats.trimmed;
  total.foreign += stats.foreign;
  total.service += stats.service;
  total.modern += stats.modern;
  total.failed += stats.failed;
  total.length += stats.length;
  for (const [name, { pass, total: count }] of Object.entries(stats.checks)) {
    const tally = (total.checks[name] ??= { pass: 0, total: 0 });
    tally.pass += pass;
    tally.total += count;
  }
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { runs: { type: 'string', default: '1' }, note: { type: 'string', default: '' } },
});
const runs = Number(values.runs);
if (!positionals.length || !Number.isInteger(runs) || runs < 1) {
  throw new Error(
    '사용법: npx tsx scripts/model-eval.ts [--runs N] [--note 메모] <모델[@생각분량]> ...',
  );
}
try {
  process.loadEnvFile();
} catch {
  // .env가 없으면 기본값으로 실행한다
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const report: string[] = [
  `# 모델 비교 결과 ${stamp}`,
  '',
  `반복: ${runs}회${values.note ? ` · ${values.note}` : ''}`,
  '',
];
const checkNames = Object.values(autoChecks).flatMap((checks) =>
  Object.values(checks).map(({ name }) => name),
);
const summary: string[] = [
  `| 모델 | 발화 | 응답 중앙값 | 다듬음 | 외국어 | 상담원 | 현대 | 길이 잘림 | 실패 | ${checkNames.join(' | ')} |`,
  `|---|---|---|---|---|---|---|---|---|${checkNames.map(() => '---|').join('')}`,
];
for (const arg of positionals) {
  const { model, effort } = parseModel(arg);
  const label = effort ? `${model} (생각 ${effort})` : model;
  const total = emptyStats();
  report.push(`## ${label}`, '');
  for (const scene of scenes) {
    for (let run = 1; run <= runs; run++) {
      console.log(`${label} · 장면 ${scene.id} · ${run}회`);
      const { out, stats } = await runScene(scene, model, effort);
      report.push(`### 장면 ${scene.id} ${scene.title}${runs > 1 ? ` (${run}회)` : ''}`, '');
      if (run === 1) report.push(...scene.checks.map((check) => `> 확인: ${check}`), '');
      report.push(...out, '');
      addStats(total, stats);
    }
  }
  const checks = checkNames.map((name) => {
    const tally = total.checks[name];
    return tally ? `${tally.pass}/${tally.total}` : '-';
  });
  summary.push(
    `| ${label} | ${total.turns} | ${median(total.latency)}ms | ${total.trimmed} | ${total.foreign} | ${total.service} | ${total.modern} | ${total.length} | ${total.failed} | ${checks.join(' | ')} |`,
  );
}
report.splice(4, 0, ...summary, '');
const dir = join('data', 'model-eval');
await mkdir(dir, { recursive: true });
const file = join(dir, `${stamp}.md`);
await writeFile(file, report.join('\n'));
console.log(`결과: ${file}`);
console.log(summary.join('\n'));
