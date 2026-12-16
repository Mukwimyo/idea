export function isUsableVector(
  vector: readonly number[] | undefined | null,
): vector is readonly number[] {
  return !!vector?.length && vector.every(Number.isFinite) && vector.some((value) => value !== 0);
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length || !isUsableVector(a) || !isUsableVector(b)) return 0;
  const normA = Math.hypot(...a);
  const normB = Math.hypot(...b);
  const dot = a.reduce((sum, value, index) => sum + (value / normA) * ((b[index] ?? 0) / normB), 0);
  return Math.max(-1, Math.min(1, dot));
}

function bigrams(text: string): Set<string> {
  const chars = Array.from(text.normalize('NFC').toLowerCase().replace(/\s+/g, ''));
  const pairs = new Set<string>();
  let previous: string | undefined;
  for (const char of chars) {
    if (previous !== undefined) pairs.add(previous + char);
    previous = char;
  }
  return pairs;
}

export function bigramJaccard(a: string, b: string): number {
  const left = bigrams(a);
  const right = bigrams(b);
  let shared = 0;
  for (const pair of left) {
    if (right.has(pair)) shared++;
  }
  const size = left.size + right.size - shared;
  return size > 0 ? shared / size : 0;
}
