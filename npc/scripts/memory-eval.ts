// 사용: npx tsx scripts/memory-eval.ts [--runs N] [모델]
// 기본값: EXAONE, 장면마다 5회. 결과는 data/memory-eval/에 Markdown으로 저장한다.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { findPersona } from '../src/cli/common.js';
import { seedMemoryStore } from '../src/cli/seed.js';
import { loadNpcConfig } from '../src/config.js';
import { RoomService } from '../src/dialogue/room-service.js';
import { chooseSpeaker } from '../src/dialogue/speaker.js';
import { loadLLMConfig, OpenAICompatibleProvider } from '../src/llm/index.js';
import { memoryQuery, minMemoryRelevance } from '../src/memory/retrieve.js';
import { bigramJaccard, cosineSimilarity, isUsableVector } from '../src/memory/similarity.js';
import { buildSummaryPrompt, isSmallTalkOnly, parseSummary } from '../src/memory/summarize.js';
import { MemoryStore } from '../src/store/memory.js';

type Line = readonly [speaker: 'npc' | 'user', content: string];

interface Scene {
  title: string;
  setting: string;
  slug: string;
  user: string;
  lines: readonly Line[];
}

const promiseScene: Scene = {
  title: '부두에서 한 약속',
  setting: '해무항 부두. 윤해온이 은채와 따로 이야기를 나눈다.',
  slug: 'yun-haeon',
  user: '은채',
  lines: [
    ['user', '잃어버린 푸른 장갑을 찾으면 저한테 돌려주실래요?'],
    ['npc', '제가 찾았습니다. 내일 저녁 일곱 시에 종탑 앞에서 푸른 장갑을 돌려드리겠습니다.'],
    ['user', '좋아요. 일곱 시에 종탑 앞으로 갈게요.'],
    ['npc', '네. 푸른 장갑은 제가 가져가겠습니다.'],
  ],
};

const scenes: Scene[] = [
  promiseScene,
  {
    title: '수리 일정 변경',
    setting: '부두공방 작업대 앞. 백소린에게 배 수리를 맡긴 손님이 찾아온다.',
    slug: 'baek-sorin',
    user: '민서',
    lines: [
      ['user', '노를 오늘 받기로 했는데, 준비됐나요?'],
      ['npc', '손잡이에 금이 더 갔어. 오늘은 못 주고 모레 아침으로 미뤄야 해.'],
      ['user', '그럼 모레 아침에 공방으로 올게요. 돛대는 아직 손대지 말아 주세요.'],
      ['npc', '알았어. 노만 고치고 돛대는 그대로 둘게.'],
    ],
  },
  {
    title: '인사와 맞장구',
    setting: '해무항 길목에서 두 사람이 잠깐 마주친다.',
    slug: 'yun-haeon',
    user: '지우',
    lines: [
      ['user', '안녕하세요.'],
      ['npc', '안녕하세요.'],
      ['user', '그럼 이만 가볼게요.'],
      ['npc', '네. 안녕히 가세요.'],
    ],
  },
];

async function prepareScene(store: MemoryStore, scene: Scene) {
  const room = await store.createRoom(scene.title, scene.setting);
  const persona = findPersona(await store.listPersonas(), scene.slug);
  const npc = await store.addParticipant(room.id, { persona_id: persona.id, user_name: null });
  const user = await store.addParticipant(room.id, { persona_id: null, user_name: scene.user });
  for (const [speaker, content] of scene.lines) {
    await store.addMessage({
      room_id: room.id,
      participant_id: speaker === 'npc' ? npc.id : user.id,
      content,
    });
  }
  return { room, persona };
}

function quote(raw: string): string {
  return raw
    .split('\n')
    .map((line) => `    ${line}`)
    .join('\n');
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { runs: { type: 'string', default: '5' } },
});
const runs = Number(values.runs);
if (positionals.length > 1 || !Number.isSafeInteger(runs) || runs < 1) {
  throw new Error('사용법은 npx tsx scripts/memory-eval.ts [--runs N] [모델] 입니다.');
}
try {
  process.loadEnvFile();
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}

const llm = loadLLMConfig({ ...process.env, LLM_MODEL: positionals[0] ?? 'exaone3.5:7.8b' });
const provider = new OpenAICompatibleProvider(llm);
const config = loadNpcConfig();
const { memory } = config;
if (!memory.enabled) throw new Error('평가에는 MEMORY_ENABLED=true가 필요합니다.');
if (memory.minMessages > promiseScene.lines.length) {
  throw new Error(
    `회상 시험에는 MEMORY_MIN_MESSAGES가 ${promiseScene.lines.length} 이하여야 합니다.`,
  );
}
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const report: string[] = [];
const summary = [
  '| 요약 장면 | 완료 | 호출 실패 | 형식 오류 응답 | 형식 오류 줄 | 출력 줄 | 보관 가능 줄 | 없음 응답 |',
  '|---|---:|---:|---:|---:|---:|---:|---:|',
];

for (const scene of scenes) {
  const store = new MemoryStore();
  await seedMemoryStore(store, ['examples']);
  const { room } = await prepareScene(store, scene);
  const participants = await store.listParticipants(room.id);
  const speaker = chooseSpeaker(participants, []);
  if (!speaker) throw new Error(`예시 인물이 없습니다 (${scene.slug}).`);
  const history = await store.listMessages(room.id);
  const last = history.at(-1);
  if (!last) throw new Error(`예시 대화에 발화가 없습니다 (${scene.title}).`);
  const lastMessageDate = new Date(last.created_at);
  const smallTalkOnly = isSmallTalkOnly(history);
  const messages = buildSummaryPrompt(speaker, room, history, participants);
  const { name } = speaker.persona.version.profile;
  report.push(
    `## 요약 · ${scene.title}`,
    '',
    '대화 원문',
    '',
    quote(
      scene.lines
        .map(([role, line]) => `${role === 'npc' ? name : scene.user}: ${line}`)
        .join('\n'),
    ),
    '',
  );
  let completed = 0;
  let errors = 0;
  let invalidLines = 0;
  let outputLines = 0;
  let parsedLines = 0;
  let noneResponses = 0;
  for (let run = 1; run <= runs; run++) {
    console.log(`${llm.model} · 요약 · ${scene.title} · ${run}회`);
    report.push(`### ${run}회`, '');
    try {
      const { content, finishReason } = smallTalkOnly
        ? { content: '없음', finishReason: undefined }
        : await provider.chat({ messages, temperature: memory.temperature });
      const lines = content.split(/\r?\n/).filter((line) => line.trim());
      const { items, malformed } = parseSummary(
        content,
        participants,
        lines.length,
        lastMessageDate,
      );
      const none = items.length === 0 && !malformed;
      const invalid = lines.filter((line) => {
        const parsed = parseSummary(line, participants, 1, lastMessageDate);
        return parsed.malformed || (!none && parsed.items.length === 0);
      }).length;
      const overLimit = items.length > memory.maxPerChunk;
      const formatError = malformed || (!none && invalid > 0) || overLimit;
      const storedCount = Math.min(items.length, memory.maxPerChunk);
      completed++;
      errors += Number(formatError);
      invalidLines += invalid;
      outputLines += lines.length;
      parsedLines += storedCount;
      noneResponses += Number(none);
      const status = smallTalkOnly ? '코드에서 거름' : `종료 ${finishReason}`;
      report.push(
        `출력 ${lines.length}줄 · 보관 가능 ${storedCount}줄 · 형식 오류 ${invalid}줄${none ? ' · 없음 응답' : ''}${overLimit ? ' · 최대 줄 수 초과' : ''}${formatError ? ' · 형식 오류 응답' : ''} · ${status}`,
        '',
        quote(content),
        '',
      );
    } catch (error) {
      report.push(`호출 실패 · ${error instanceof Error ? error.message : String(error)}`, '');
    }
  }
  summary.push(
    `| ${scene.title} | ${completed} | ${runs - completed} | ${errors} | ${invalidLines} | ${outputLines} | ${parsedLines} | ${noneResponses} |`,
  );
}

const question = '해온 씨, 저한테 푸른 장갑을 돌려주기로 한 약속이 언제 어디였죠?';
const recallScenes = [
  {
    title: '다른 방에서 약속 확인 (같은 날)',
    setting: '같은 날 해무항 시장 입구. 윤해온과 은채가 다시 만났다.',
    now: '2026-11-30T12:00:00Z',
    criteria: '내일, 저녁(또는 오후), 일곱 시(또는 7시), 종탑을 모두 찾는다.',
    passes: (answer: string) =>
      answer.includes('내일') &&
      answer.includes('종탑') &&
      /(?:저녁|오후)\s*(?:일곱|7)\s*시/.test(answer),
  },
  {
    title: '다른 방에서 약속 확인 (다음 날)',
    setting: '다음 날 해무항 시장 입구. 윤해온과 은채가 다시 만났다.',
    now: '2026-12-01T12:00:00Z',
    criteria: '오늘, 저녁, 일곱 시(또는 7시), 종탑을 모두 찾고 내일이 없어야 한다.',
    passes: (answer: string) =>
      ['오늘', '저녁', '종탑'].every((word) => answer.includes(word)) &&
      /(?:일곱\s*시|7시)/.test(answer) &&
      !answer.includes('내일'),
  },
];
const embedder = memory.embeddingModel
  ? provider.createEmbeddingProvider(memory.embeddingModel)
  : undefined;
const recallSummary: string[] = [];
for (const scene of recallScenes) {
  report.push(
    `## 회상 · ${scene.title}`,
    '',
    `방 B 질문은 “${question}”이다.`,
    `자동 판정은 다음 기준을 따른다. ${scene.criteria} 문맥은 원문에서 확인한다.`,
    '',
  );
  let recalled = 0;
  let completedRecall = 0;
  for (let run = 1; run <= runs; run++) {
    console.log(`${llm.model} · 회상 · ${scene.title} · ${run}회`);
    report.push(`### ${run}회`, '');
    try {
      let time = new Date('2026-11-30T12:00:00Z');
      const now = () => time;
      const store = new MemoryStore(now);
      await seedMemoryStore(store, ['examples']);
      const embeddedQueries = new Map<string, number[]>();
      const service = new RoomService(
        store,
        provider,
        config,
        now,
        embedder && {
          async embed(texts) {
            const vectors = await embedder.embed(texts);
            if (texts.length === 1 && texts[0] !== undefined && vectors[0] !== undefined) {
              embeddedQueries.set(texts[0], vectors[0]);
            }
            return vectors;
          },
        },
      );
      const { room: a, persona } = await prepareScene(store, promiseScene);
      await service.flushMemory(a.id, persona.id);
      embeddedQueries.clear();
      time = new Date(scene.now);
      const { room: b } = await prepareScene(store, {
        ...promiseScene,
        title: scene.title,
        setting: scene.setting,
        lines: [['user', question]],
      });
      const search = memoryQuery(await store.listMessages(b.id), b.setting);
      const stored = await store.listMemories(persona.id);
      const { message, generation, snapshot, memoryCount } = await service.runTurn(b.id);
      const queryVector = embeddedQueries.get(search);
      const chosen = snapshot.content.match(/^\[기억\][\s\S]*?(?=^\[지금 상황\])/m)?.[0].trimEnd();
      const passed = scene.passes(message.content);
      completedRecall++;
      recalled += Number(passed);
      report.push(
        `자동 판정 ${passed ? '통과' : '미통과'} · 방 A 저장 ${stored.length}개 · 방 B 선택 ${memoryCount}개`,
        '',
        `방 A 기억별 유사도 (최소 관련도 bigram ${minMemoryRelevance.bigram}, 임베딩 코사인 ${minMemoryRelevance.cosine})`,
        '',
        ...stored.map(({ content, embedding, embedding_model }) => {
          const cosine =
            isUsableVector(queryVector) &&
            isUsableVector(embedding) &&
            embedding_model === memory.embeddingModel &&
            queryVector.length === embedding.length
              ? cosineSimilarity(queryVector, embedding).toFixed(4)
              : '없음';
          return `- bigram ${bigramJaccard(search, content).toFixed(4)} · 코사인 ${cosine} · ${content}`;
        }),
        '',
        '방 B에서 고른 기억',
        '',
        chosen ? quote(chosen) : '없음',
        '',
        '대답 원문',
        '',
        quote(generation.raw_content ?? message.content),
        '',
      );
      if (generation.raw_content !== null) {
        report.push('사용자에게 표시한 대답', '', quote(message.content), '');
      }
    } catch (error) {
      report.push(`실패 · ${error instanceof Error ? error.message : String(error)}`, '');
    }
  }
  recallSummary.push(
    `회상 · ${scene.title} · 자동 판정 ${recalled}/${runs}회 통과 · 실행 실패 ${runs - completedRecall}회`,
  );
}
const header = [
  `# D-015-D 기억 평가 ${stamp}`,
  '',
  `모델 ${llm.model} · 임베딩 ${memory.embeddingModel || 'bigram'} · 반복 ${runs}회`,
  '',
  ...summary,
  '',
  ...recallSummary,
  '',
  '대화에 없는 내용은 대화와 요약 원문을 대조해 사람이 판정한다. 검토 결과는 docs/MODEL_EVAL.md에 기록한다.',
  '',
];
const dir = join('data', 'memory-eval');
await mkdir(dir, { recursive: true });
const file = join(dir, `${stamp}.md`);
await writeFile(file, [...header, ...report].join('\n'));
console.log(`결과: ${file}`);
console.log([...summary, ...recallSummary].join('\n'));
