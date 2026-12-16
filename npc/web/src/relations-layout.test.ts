import { describe, expect, it } from 'vitest';
import { layoutRelations } from './relations-layout.js';

describe('관계도 배치', () => {
  const center = { x: 200, y: 150 };

  it('인물이 없으면 좌표도 없다', () => {
    expect(layoutRelations(0, center, 100)).toEqual([]);
  });

  it('한 명은 중앙에 놓인다', () => {
    expect(layoutRelations(1, center, 100)).toEqual([center]);
  });

  it.each([2, 4, 9])('%i명을 원 위에 같은 간격으로 배치한다', (count) => {
    const radius = 100;
    const points = layoutRelations(count, center, radius);
    expect(points).toHaveLength(count);
    expect(points[0]).toEqual({ x: center.x, y: center.y - radius });
    points.forEach((point, index) => {
      const next = points[(index + 1) % count]!;
      expect(Math.hypot(point.x - center.x, point.y - center.y)).toBeCloseTo(radius);
      expect(Math.hypot(point.x - next.x, point.y - next.y)).toBeCloseTo(
        2 * radius * Math.sin(Math.PI / count),
      );
    });
  });
});
