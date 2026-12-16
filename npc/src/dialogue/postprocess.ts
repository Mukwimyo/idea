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

/** 맨 앞의 괄호 행동 묘사 "(고개를 끄덕이며) 대사"를 *별표*로 맞춘다 (프롬프트가 *별표*를 쓰라고 한다) */
function leadingParensToActions(text: string): string {
  return text
    .replace(
      /^[(（]([^()（）\n]{1,40})[)）][^\S\r\n]*/,
      (_match, action: string) => `*${action.trim()}* `,
    )
    .trimEnd();
}

/**
 * 자기 이름으로 시작하는 3인칭 해설 + 따옴표 대사("복례가 혀를 찬다. "그게 뭐여."")를
 * *해설* 대사 형식으로 바꾼다. 별표가 이미 있거나 따옴표 대사가 없으면 그대로 둔다 (D-017)
 */
function narrationToActions(text: string, speaker: string): string {
  if (!speaker || text.includes('*')) return text;
  if (!new RegExp(`^(?:${speaker})(?:[이가은는도의]|,|\\s)`).test(text)) return text;
  const parts = text.split(/["“”]/);
  if (parts.length < 3 || parts.length % 2 === 0) return text;
  // 닫는 따옴표 바로 뒤에 글자가 붙으면("좋아"라고) 대사가 아니라 인용이다
  if (parts.some((part, index) => index % 2 === 0 && index > 0 && /^\S/.test(part))) return text;
  return parts
    .map((part, index) => {
      const trimmed = part.trim();
      if (!trimmed) return '';
      return index % 2 === 0 ? `*${trimmed}*` : trimmed;
    })
    .filter(Boolean)
    .join(' ');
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
  // 다른 사람(주로 사용자) 대사부터 이어 쓴 응답("이웃: …\n오복례: …")은 자기 이름표 줄부터 쓴다 (D-017)
  const label = (names: string) => `^[^\\S\\r\\n]*(?:\\*\\*)?(?:${names})(?:\\*\\*)?[^\\S\\r\\n]*:`;
  const ownLine =
    speaker && others && new RegExp(label(others)).test(raw.trimStart())
      ? new RegExp(label(speaker), 'm').exec(raw)
      : null;
  const body = ownLine ? raw.slice(ownLine.index) : raw;
  // 이름표는 맨 앞이나, 맨 앞 행동 묘사(*...*, (...)) 바로 뒤에 붙는다. 행동 묘사는 남긴다
  const leading = speaker
    ? body.replace(
        new RegExp(
          `^(\\s*(?:(?:\\*[^*\\n]*\\*|\\([^)\\n]*\\))[^\\S\\r\\n]*)*)(?:\\[(?:${speaker})\\](?:[^\\S\\r\\n]*:)?|(?:\\*\\*(?:${speaker})\\*\\*|(?:${speaker}))[^\\S\\r\\n]*:)[^\\S\\r\\n]*`,
        ),
        '$1',
      )
    : body;
  // 한 줄 안에서 대본처럼 이어 쓴 이름표: 문장 끝(.!?~…)이나 행동 묘사·괄호·따옴표 뒤에 오는 "이름:" (D-017)
  const boundary = `[.!?~…*)"”'’][^\\S\\r\\n]+`;
  const response = speaker
    ? leading.replace(
        new RegExp(
          `(${boundary})(?:\\*\\*)?(?:${speaker})(?:\\*\\*)?[^\\S\\r\\n]*:[^\\S\\r\\n]*`,
          'g',
        ),
        '$1',
      )
    : leading;
  const inline = others
    ? new RegExp(`${boundary}(?:\\*\\*)?(?:${others})(?:\\*\\*)?[^\\S\\r\\n]*:`).exec(response)
    : null;
  const cutoffs = [
    others
      ? response.search(
          new RegExp(`^[^\\S\\r\\n]*(?:\\*\\*)?(?:${others})(?:\\*\\*)?[^\\S\\r\\n]*:`, 'm'),
        )
      : -1,
    inline ? inline.index + 1 : -1,
  ].filter((index) => index >= 0);
  const cutoff = cutoffs.length ? Math.min(...cutoffs) : -1;
  return stripServiceClosing(
    normalizeActions(
      leadingParensToActions(
        narrationToActions(
          unwrapQuotes((cutoff < 0 ? response : response.slice(0, cutoff)).trim()),
          speaker,
        ),
      ),
    ),
  );
}
