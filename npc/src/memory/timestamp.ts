export function compareTimestamps(a: string, b: string): number {
  const difference = Date.parse(a) - Date.parse(b);
  if (difference !== 0) return difference;
  // PostgreSQL 시각은 밀리초보다 정밀할 수 있다.
  const fraction = (time: string) => (time.match(/:\d\d\.(\d+)/)?.[1] ?? '').padEnd(6, '0');
  const left = fraction(a);
  const right = fraction(b);
  return left < right ? -1 : Number(left > right);
}
