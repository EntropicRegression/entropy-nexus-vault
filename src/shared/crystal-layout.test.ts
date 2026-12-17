import { describe, expect, it } from 'vitest';
import { arrangeInterior, defaultLayoutParams, interiorRadius, minimumScreenGap } from './crystal-layout';

const ids = (count: number) => Array.from({ length: count }, (_, index) => 'node-' + String(index).padStart(2, '0'));
const limit = Math.max(...defaultLayoutParams.radii);

describe('星系內部重新排列(使用者 2026-12-17)', () => {
  it('每個成員都有位置,固定不變,都在座標上限內', () => {
    const members = ids(9);
    const first = arrangeInterior(members);
    expect([...first.keys()].sort()).toEqual(members);
    expect(arrangeInterior([...members].reverse())).toEqual(first);
    for (const point of first.values()) expect(point.every((value) => Math.abs(value) <= limit)).toBe(true);
  });

  it('總管在正中心,其他成員平均分布在同一層殼上', () => {
    const arranged = arrangeInterior(ids(6), 'node-03');
    expect(arranged.get('node-03')).toEqual([0, 0, 0]);
    const radius = interiorRadius(5);
    for (const [id, [x, y, z]] of arranged) {
      if (id === 'node-03') continue;
      expect(Math.hypot(x, y / 0.6, z)).toBeCloseTo(radius, 0);
    }
  });

  it('單獨一個節點放在中心;不在名單裡的中心節點不算', () => {
    expect(arrangeInterior(['solo'])).toEqual(new Map([['solo', [0, 0, 0]]]));
    expect(arrangeInterior(['a', 'b'], 'missing').get('a')).not.toEqual([0, 0, 0]);
  });

  it('畫面上彼此拉開:最小間距不低於水晶的螢幕間距下限', () => {
    for (const count of [3, 8, 14, 24]) {
      const points = [...arrangeInterior(ids(count), 'node-00').values()];
      expect(minimumScreenGap(points)).toBeGreaterThan(defaultLayoutParams.minScreenGap.at(-1)! * 0.5);
    }
  });
});
