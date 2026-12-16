// D-019-A. 사용: npx tsx scripts/finetune-data.ts [--worlds ID,...] [--scenes ID,...] [--runs N] [--candidates N] [--temperature T] [Kanana 모델]
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { seedMemoryStore } from '../src/cli/seed.js';
import { loadNpcConfig } from '../src/config.js';
import type { NpcConfig } from '../src/config.js';
import { postprocessResponse } from '../src/dialogue/postprocess.js';
import { RoomService } from '../src/dialogue/room-service.js';
import { chooseSpeaker, participantName } from '../src/dialogue/speaker.js';
import { loadLLMConfig, OpenAICompatibleProvider } from '../src/llm/index.js';
import type { ChatMessage, ChatRequest, ChatResponse, LLMProvider } from '../src/llm/index.js';
import { MemoryStore } from '../src/store/memory.js';
import type { DialogueParticipant } from '../src/store/types.js';
import { assessDialogue, bigrams, spoken } from './dialogue-checks.js';
import { world as biyeonryeong } from './finetune-fixtures/biyeonryeong/scenes.js';
import { world as moraegot } from './finetune-fixtures/moraegot/scenes.js';
import type { Scene, World } from './finetune-fixtures/types.js';
import { world as yeoulOrbit } from './finetune-fixtures/yeoul-orbit/scenes.js';

const worlds = [moraegot, yeoulOrbit, biyeonryeong];
const fixturesDir = join(import.meta.dirname, 'finetune-fixtures');
const defaultModel = 'cookieshake/kanana-1.5-8b-instruct-2505:Q4_K_M';

interface Candidate {
  response: ChatResponse;
  target: string;
}

interface ExampleContext {
  world: string;
  scene: string;
  speaker: string;
}

/** 후보가 떨어진 이유. 통과하면 빈 배열. 응답 다듬기가 고친 후보는 고친 대사를 목표로 받아들인다 (D-019 2번) */
export function rejectReasons(
  { response, target }: Candidate,
  checks: Parameters<typeof assessDialogue>[1],
): string[] {
  const reasons: string[] = [];
  if (response.finishReason !== 'stop') reasons.push(`종료:${response.finishReason}`);
  if (!spoken(target)) reasons.push('빈 대사');
  if (reasons.length) return reasons;
  const { styleOk, ...flags } = assessDialogue(target, checks);
  if (styleOk === false) reasons.push('말투');
  for (const [name, flagged] of Object.entries(flags)) if (flagged) reasons.push(name);
  return reasons;
}

export function chooseCandidates(
  candidates: readonly Candidate[],
  checks: Parameters<typeof assessDialogue>[1],
): { accepted: Candidate[]; selected: Candidate | undefined; rejected: string[][] } {
  const reasons = candidates.map((candidate) => rejectReasons(candidate, checks));
  const accepted = candidates.filter((_, index) => reasons[index]?.length === 0);
  // 다음 턴으로 이어 붙일 후보는 다듬지 않은 원문을 우선한다
  const selected =
    accepted.find(({ response, target }) => response.content === target) ?? accepted[0];
  return { accepted, selected, rejected: reasons.filter((list) => list.length) };
}

export function buildExample(
  messages: readonly ChatMessage[],
  { response, target }: Candidate,
  context: ExampleContext,
) {
  return {
    messages: messages.map((message) => ({ ...message })),
    target,
    meta: {
      ...context,
      model: response.model,
      raw_changed: response.content !== target,
    },
  };
}

type Example = ReturnType<typeof buildExample>;

function participantNames(participant: DialogueParticipant): string[] {
  return [participantName(participant), ...(participant.persona?.version.profile.aliases ?? [])];
}

function isFactCheck({ messages, temperature, maxTokens }: ChatRequest): boolean {
  return (
    temperature === 0 &&
    maxTokens === 100 &&
    messages[0]?.content.startsWith('[아는 것]\n') === true
  );
}

class NoAcceptedCandidate extends Error {
  constructor(readonly reasons: string[][]) {
    super('통과 후보 없음');
  }
}

export async function runScene(
  world: World,
  scene: Scene,
  base: LLMProvider,
  config: NpcConfig,
  candidateCount: number,
) {
  const store = new MemoryStore();
  await seedMemoryStore(store, [join(fixturesDir, world.id)]);
  const personas = await store.listPersonas();
  const room = await store.createRoom(scene.title, scene.setting);
  for (const slug of scene.npcs) {
    const persona = personas.find((item) => item.slug === slug);
    if (!persona) throw new Error(`학습 인물이 없습니다 (${world.id}/${slug}).`);
    await store.addParticipant(room.id, { persona_id: persona.id, user_name: null });
  }
  const user =
    'user' in scene
      ? await store.addParticipant(room.id, { persona_id: null, user_name: scene.user })
      : undefined;
  const participants = await store.listParticipants(room.id);
  const earlier: Set<string>[] = [];
  const examples: Example[] = [];
  let draftDialogue: ((request: ChatRequest) => Promise<ChatResponse>) | undefined;
  const provider: LLMProvider = {
    name: base.name,
    listModels: () => base.listModels(),
    chat: (request) => {
      if (!draftDialogue || isFactCheck(request)) return base.chat(request);
      // 같은 요청으로 후보를 뽑는다. 발화 저장 뒤 기억 요약 요청은 공급자로 바로 보낸다.
      const draft = draftDialogue;
      draftDialogue = undefined;
      return draft(request);
    },
  };
  const service = new RoomService(store, provider, config);
  const turns =
    'lines' in scene ? scene.lines : Array.from({ length: scene.turns }, () => undefined);
  for (const [index, line] of turns.entries()) {
    if (line !== undefined && user) {
      await store.addMessage({ room_id: room.id, participant_id: user.id, content: line });
    }
    const speaker = chooseSpeaker(participants, await store.listMessages(room.id));
    if (!speaker) throw new Error(`학습 장면에서 화자를 고를 수 없습니다 (${scene.id}).`);
    const {
      slug,
      version: { profile },
    } = speaker.persona;
    const style = world.styles[slug];
    if (!style) throw new Error(`학습 인물의 말투 판정이 없습니다 (${slug}).`);
    const names = participantNames(speaker);
    const others = participants.filter(({ id }) => id !== speaker.id).flatMap(participantNames);
    let turnExamples: Example[] = [];
    draftDialogue = async (request) => {
      const candidates: Candidate[] = [];
      for (let sample = 0; sample < candidateCount; sample++) {
        const response = await base.chat(request);
        candidates.push({ response, target: postprocessResponse(response.content, names, others) });
      }
      const { accepted, selected, rejected } = chooseCandidates(candidates, {
        profile,
        ...style,
        modern: world.modern,
        earlier,
      });
      if (!selected) throw new NoAcceptedCandidate(rejected);
      const context = { world: world.id, scene: scene.id, speaker: slug };
      turnExamples = accepted.map((candidate) =>
        buildExample(request.messages, candidate, context),
      );
      return selected.response;
    };
    try {
      const { message } = await service.runTurn(room.id, { speaker: speaker.id });
      earlier.push(bigrams(message.content));
      examples.push(...turnExamples);
    } catch (error) {
      if (!(error instanceof NoAcceptedCandidate)) throw error;
      return { examples, stoppedAt: index + 1, reasons: error.reasons };
    }
  }
  return { examples, stoppedAt: undefined, reasons: [] as string[][] };
}

function selectIds<T extends { id: string }>(
  items: T[],
  raw: string | undefined,
  option: string,
): T[] {
  if (raw === undefined) return items;
  const ids = raw.split(',').map((id) => id.trim());
  for (const id of ids) {
    if (!items.some((item) => item.id === id)) {
      throw new Error(`${option}에서 알 수 없는 ID입니다 (${id}).`);
    }
  }
  return items.filter((item) => ids.includes(item.id));
}

function positiveInteger(raw: string, option: string): number {
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1)
    throw new Error(`${option}은 양의 정수여야 합니다.`);
  return value;
}

function markdownExample({ messages, target, meta }: Example, index: number): string {
  const code = (text: string) =>
    text
      .split('\n')
      .map((line) => `    ${line}`)
      .join('\n');
  const blocks = messages.map(({ role, content }) => `#### ${role}\n\n${code(content)}`);
  return [
    `## 예시 ${index}`,
    `#### 메타데이터\n\n${code(JSON.stringify(meta, null, 2))}`,
    ...blocks,
    `#### 목표 대사\n\n${code(target)}`,
  ].join('\n\n');
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      worlds: { type: 'string' },
      scenes: { type: 'string' },
      runs: { type: 'string', default: '1' },
      candidates: { type: 'string', default: '3' },
      temperature: { type: 'string', default: '0.8' },
    },
  });
  const [model = defaultModel] = positionals;
  if (positionals.length > 1 || !model.trim()) throw new Error('Kanana 모델 하나를 지정하세요.');
  const runs = positiveInteger(values.runs, '--runs');
  const candidateCount = positiveInteger(values.candidates, '--candidates');
  const temperature = Number(values.temperature);
  if (!values.temperature.trim() || !Number.isFinite(temperature) || temperature < 0) {
    throw new Error('--temperature는 0 이상의 유한한 수여야 합니다.');
  }
  const available = selectIds(worlds, values.worlds, '--worlds').flatMap((world) =>
    world.scenes.map((scene) => ({ id: scene.id, world, scene })),
  );
  const selected = selectIds(available, values.scenes, '--scenes');
  const base = new OpenAICompatibleProvider(loadLLMConfig({ ...process.env, LLM_MODEL: model }));
  const config = { ...loadNpcConfig(), temperature, factCheck: true };
  const dir = join('data', 'finetune');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const jsonl = join(dir, `${stamp}.jsonl`);
  const markdown = join(dir, `${stamp}.md`);
  await mkdir(dir, { recursive: true });
  await writeFile(jsonl, '', { flag: 'wx' });
  await writeFile(markdown, '# 파인튜닝 후보\n\n', { flag: 'wx' });
  let count = 0;
  for (let run = 1; run <= runs; run++) {
    for (const { world, scene } of selected) {
      const { examples, stoppedAt, reasons } = await runScene(
        world,
        scene,
        base,
        config,
        candidateCount,
      );
      if (examples.length) {
        await appendFile(
          jsonl,
          examples.map((example) => JSON.stringify(example)).join('\n') + '\n',
        );
        await appendFile(
          markdown,
          examples
            .map((example, index) => markdownExample(example, count + index + 1))
            .join('\n\n') + '\n\n',
        );
        count += examples.length;
      }
      const stopped =
        stoppedAt === undefined
          ? ''
          : ` (턴 ${stoppedAt}에서 통과 후보 없음: ${reasons.map((list) => list.join('+')).join(', ')})`;
      console.log(`[${run}/${runs}] ${world.id}/${scene.id}: 예시 ${examples.length}개${stopped}`);
    }
  }
  console.log(`예시 ${count}개 저장: ${jsonl}, ${markdown}`);
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
