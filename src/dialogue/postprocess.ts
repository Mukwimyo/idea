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
  return unwrapQuotes((cutoff < 0 ? response : response.slice(0, cutoff)).trim());
}
