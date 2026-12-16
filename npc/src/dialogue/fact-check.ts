import type { KnowledgeItem } from '../store/types.js';
import type { ChatMessage } from '../llm/index.js';

// D-018-C 사실 짚기: 대사를 만들기 전에 직전 발화를 [아는 것]에 비춰 한 줄로 답하게 하고,
// 그 답을 대사 프롬프트 끝에 "속으로 떠올린다"로 넣는다.
// 8B 모델은 "틀림/맞음" 분류는 못 해도 예/아니요 답과 근거 사실 문장은 잘 쓴다 (docs/MODEL_EVAL.md "D-018-C")

export type FactCheck =
  | { kind: 'fact'; fact: string } // 예/아니요 뒤의 근거 사실
  | { kind: 'unknown' } // [아는 것]에 관련 내용이 없음
  | { kind: 'none' }; // 확인할 사실이 없거나 답을 읽지 못함

// 조사·어미처럼 어디에나 나오는 글자 쌍은 겹침으로 세지 않는다
const commonPairs = new Set(
  '에서 니다 습니 는다 하는 이다 있다 한다 으로 에는 하고 지만 는데 어요 아요 해요 세요 했다 있는 없는 그런 이런'.split(
    ' ',
  ),
);

function contentPairs(text: string): Set<string> {
  const chars = Array.from(text.normalize('NFC').replace(/[^0-9a-zA-Z가-힣]/g, ''));
  const pairs = new Set<string>();
  for (let index = 1; index < chars.length; index++) {
    const pair = `${chars[index - 1]}${chars[index]}`;
    if (!commonPairs.has(pair)) pairs.add(pair);
  }
  return pairs;
}

/** 상대의 말과 글자 쌍이 minShared개 이상 겹치는 지식을 많이 겹치는 순으로 최대 limit개 */
export function relatedKnowledge<T extends Pick<KnowledgeItem, 'title' | 'content'>>(
  knowledge: readonly T[],
  line: string,
  minShared = 3,
  limit = 2,
): T[] {
  const linePairs = contentPairs(line);
  return knowledge
    .map((item) => {
      const pairs = contentPairs(`${item.title} ${item.content}`);
      let shared = 0;
      for (const pair of linePairs) if (pairs.has(pair)) shared++;
      return { item, shared };
    })
    .filter(({ shared }) => shared >= minShared)
    .sort((a, b) => b.shared - a.shared)
    .slice(0, limit)
    .map(({ item }) => item);
}

export function buildFactCheckMessages(
  knowledge: readonly Pick<KnowledgeItem, 'content'>[],
  line: string,
): ChatMessage[] {
  const known = knowledge.length
    ? knowledge.map(({ content }) => `- ${content}`).join('\n')
    : '- (없음)';
  return [
    {
      role: 'system',
      content: `[아는 것]
${known}

위 [아는 것]만 근거로 상대의 말에 한 줄로 답한다.
- 상대가 말한 내용이 [아는 것]과 같으면: "예, " 뒤에 근거
- 상대가 말한 내용이 [아는 것]과 다르면: "아니요, " 뒤에 [아는 것]의 사실
- [아는 것]에 관련 내용이 없으면: "모름"
- 확인할 사실이 없는 말(주문, 인사, 감정, 열린 질문)이면: "해당 없음"`,
    },
    { role: 'user', content: `상대의 말: ${line}` },
  ];
}

export function parseFactCheck(output: string): FactCheck {
  const line = (output.trim().split('\n')[0] ?? '').replace(/^[\s"'*]+/, '');
  if (/^모(름|릅|르)/.test(line)) return { kind: 'unknown' };
  const answer = /^(?:아니(?:요|오)|예|네)\s*[,.:]?\s*(.*)$/.exec(line);
  if (!answer) return { kind: 'none' };
  const fact = (answer[1] ?? '').replace(/^["']+|["']+$/g, '').trim();
  // "예, [아는 것]과 같습니다"처럼 근거가 없는 답은 쓰지 않는다
  if (fact.length < 8 || fact.includes('[아는 것]')) return { kind: 'none' };
  return { kind: 'fact', fact: /[.!?다요]$/.test(fact) ? fact : `${fact}.` };
}

/** 관련 지식이 있으면 그 내용을, 없으면 LLM 확인 결과를 쓴다 */
export function relatedKnowledgeCue(
  related: readonly Pick<KnowledgeItem, 'content'>[],
): string | undefined {
  if (!related.length) return undefined;
  return factCheckCue({ kind: 'fact', fact: related.map(({ content }) => content).join(' ') });
}

export function factCheckCue(check: FactCheck): string | undefined {
  if (check.kind === 'fact') {
    return `(속으로 떠올린다: ${check.fact} 상대의 말이 이와 다르면 동의하지 말고 바로잡는다)`;
  }
  if (check.kind === 'unknown') {
    return '(속으로 확인한다: [아는 것]에는 없는 일이다. 앞의 대화나 자기 설정·주변에서 알 수 있는 일이면 그대로 답하고, 아니면 지어내지 말고 모른다고 한다)';
  }
  return undefined;
}
