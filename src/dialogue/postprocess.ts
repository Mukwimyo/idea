function namePattern(names: readonly string[]): string {
  return names
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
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
  return (cutoff < 0 ? response : response.slice(0, cutoff)).trim();
}
