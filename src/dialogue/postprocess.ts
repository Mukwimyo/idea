function namePattern(names: readonly string[]): string {
  return names
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
}

const quotePairs: Record<string, string> = { '"': '"', '“': '”', '「': '」' };

/** 대사 전체를 감싼 따옴표 한 쌍을 벗긴다. 안쪽에 같은 따옴표가 또 있으면 인용으로 보고 그대로 둔다 */
function unwrapQuotes(text: string): string {
  const close = quotePairs[text[0] ?? ''];
  if (!close || text.length < 2 || !text.endsWith(close)) return text;
  const inner = text.slice(1, -1);
  if (inner.includes(text[0] ?? '') || inner.includes(close)) return text;
  return inner.trim();
}

/**
 * 행동 묘사 표기를 *행동* 하나로 맞춘다: *[행동]*·*(행동)* → *행동*, 별표 안쪽 앞뒤 공백 제거, 줄 안의 연속 공백 정리.
 * 별표 개수가 홀수면 짝을 알 수 없으므로 행동 부분은 건드리지 않는다
 */
function normalizeActions(text: string): string {
  const parts = text.split('*');
  if (parts.length % 2 === 1) {
    for (let index = 1; index < parts.length; index += 2) {
      parts[index] = (parts[index] ?? '').trim().replace(/^[[(（]\s*(.*?)\s*[\])）]$/s, '$1');
    }
  }
  return parts.join('*').replace(/[ \t]{2,}/g, ' ');
}

/** 상담원식 끝인사·도움 제안 문장 */
const serviceClosing =
  /도움이?\s*(더\s*)?필요하(신가요|시면|세요)|궁금한\s*(점|것)이?\s*(있으|더|생기)|다른\s*질문|추가로\s*(궁금|필요|도움)/;
const actionOnly = /^\*[^*]*\*$/;

/**
 * 대답 끝에 붙은 상담원식 문장을 지운다. 사이에 낀 행동 묘사(*...*)는 남긴다.
 * 지우고 나면 남는 대사가 없을 때는 원문을 그대로 둔다
 */
function stripServiceClosing(text: string): string {
  const sentences = text.split(/(?<=[.?!…])[ \t]+/);
  const trailingActions: string[] = [];
  let changed = false;
  while (sentences.length > 1) {
    const last = sentences.at(-1) ?? '';
    if (actionOnly.test(last)) {
      trailingActions.unshift(last);
      sentences.pop();
    } else if (serviceClosing.test(last.replace(/\*[^*]*\*/g, ''))) {
      sentences.pop();
      changed = true;
    } else {
      break;
    }
  }
  if (!changed || sentences.every((sentence) => actionOnly.test(sentence))) return text;
  return [...sentences, ...trailingActions].join(' ');
}

export function postprocessResponse(
  raw: string,
  speakerNames: readonly string[],
  otherNames: readonly string[],
): string {
  const speaker = namePattern(speakerNames);
  const others = namePattern(otherNames.filter((name) => !speakerNames.includes(name)));
  const response = speaker
    ? raw.replace(
        new RegExp(
          `^\\s*(?:\\[(?:${speaker})\\](?:[^\\S\\r\\n]*:)?|(?:\\*\\*(?:${speaker})\\*\\*|(?:${speaker}))[^\\S\\r\\n]*:)`,
        ),
        '',
      )
    : raw;
  const cutoff = others
    ? response.search(
        new RegExp(`^[^\\S\\r\\n]*(?:\\*\\*)?(?:${others})(?:\\*\\*)?[^\\S\\r\\n]*:`, 'm'),
      )
    : -1;
  return stripServiceClosing(
    normalizeActions(unwrapQuotes((cutoff < 0 ? response : response.slice(0, cutoff)).trim())),
  );
}
