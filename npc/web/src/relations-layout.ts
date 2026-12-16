interface Point {
  x: number;
  y: number;
}

export function layoutRelations(count: number, center: Point, radius: number): Point[] {
  if (count === 1) return [{ ...center }];
  return Array.from({ length: count }, (_, index) => {
    const angle = (2 * Math.PI * index) / count - Math.PI / 2;
    return { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) };
  });
}
