import { describe, expect, it } from 'vitest';
import type { GalaxyBridge } from './galaxies';
import { arrangeGalaxies, galaxyLayout, placeGalaxies, ringPlan } from './galaxy-layout';
import type { Point2 } from './galaxy-layout';

const bridge = (a: string, b: string, count: number): GalaxyBridge =>
  ({ a: a < b ? a : b, b: a < b ? b : a, delegations: count, meetings: 0, dual: 0, count, weight: 1 });
const distance = (p: Point2, q: Point2) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const radius = (p: Point2) => Math.hypot(p[0], p[1]);
const angle = (p: Point2) => (Math.atan2(p[1], p[0]) + 2 * Math.PI) % (2 * Math.PI);
const { slot, firstRing } = galaxyLayout;
const keys = (count: number) => Array.from({ length: count }, (_, index) => 'p_' + String(index).padStart(2, '0'));

function noOverlap(points: Iterable<Point2>) {
  const list = [...points];
  for (const [index, point] of list.entries()) {
    expect(radius(point)).toBeGreaterThanOrEqual(firstRing * 0.95 - 0.01);
    for (const other of list.slice(index + 1)) expect(distance(point, other)).toBeGreaterThanOrEqual(slot * 0.95 - 0.01);
  }
}

/** Straight bridges that cross (no shared end). */
function crossings(positions: ReadonlyMap<string, Point2>, bridges: readonly GalaxyBridge[]) {
  const side = (p: Point2, q: Point2, r: Point2) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  let count = 0;
  for (let i = 0; i < bridges.length; i++) for (let j = i + 1; j < bridges.length; j++) {
    const e = bridges[i], f = bridges[j];
    if (new Set([e.a, e.b, f.a, f.b]).size < 4) continue;
    const [p, q, r, s] = [e.a, e.b, f.a, f.b].map((key) => positions.get(key)!);
    if (side(p, q, r) * side(p, q, s) < 0 && side(r, s, p) * side(r, s, q) < 0) count++;
  }
  return count;
}

/** Length of the mean unit vector of the directions around the hub: 0 = balanced. */
function directionBias(points: readonly Point2[]) {
  const sx = points.reduce((sum, p) => sum + Math.cos(angle(p)), 0), sy = points.reduce((sum, p) => sum + Math.sin(angle(p)), 0);
  return Math.hypot(sx, sy) / points.length;
}

describe('星系座標:環繞中樞(DESIGN.md §6.10,白板 #59)', () => {
  it('決定式:同樣的群與星橋,不管輸入順序都得到同樣的位置', () => {
    const list = keys(9);
    const bridges = [bridge('p_00', 'p_01', 5), bridge('p_02', 'p_07', 1), bridge('p_03', 'p_05', 3)];
    expect(arrangeGalaxies(list, bridges)).toEqual(arrangeGalaxies([...list].reverse(), [...bridges].reverse()));
    expect(placeGalaxies(new Map(), list, bridges)).toEqual(placeGalaxies(new Map(), [...list].reverse(), bridges));
  });

  it('沒有合作時 16 個以內排成一圈:到中樞等距、相鄰等角、方向平衡、不重疊', () => {
    for (const count of [3, 8, 12, 16]) {
      const arranged = [...arrangeGalaxies(keys(count), []).values()];
      const r = radius(arranged[0]);
      for (const point of arranged) expect(radius(point)).toBeCloseTo(r, 1);
      const angles = arranged.map(angle).sort((x, y) => x - y);
      for (let i = 1; i < angles.length; i++) expect(angles[i] - angles[i - 1]).toBeCloseTo(2 * Math.PI / count, 2);
      expect(directionBias(arranged)).toBeLessThan(1e-4); // positions are rounded to 0.01
      noOverlap(arranged);
    }
  });

  it('數量多時從多圈起步;合作密切的群聚在一起,不重疊、整體不偏一側(使用者 2026-12-07 群集)', () => {
    const list = keys(40);
    const bridges = [bridge('p_39', 'p_38', 20), bridge('p_39', 'p_37', 15), bridge('p_38', 'p_37', 9), bridge('p_10', 'p_11', 1)];
    const plan = ringPlan(40);
    expect(plan.length).toBeGreaterThan(1);
    expect(plan.reduce((sum, ring) => sum + ring.size, 0)).toBe(40);
    const arranged = arrangeGalaxies(list, bridges);
    for (const [a, b] of [['p_39', 'p_38'], ['p_39', 'p_37'], ['p_38', 'p_37']]) {
      expect(distance(arranged.get(a)!, arranged.get(b)!)).toBeLessThan(slot * 1.6);
    }
    noOverlap(arranged.values());
    expect(directionBias([...arranged.values()])).toBeLessThan(0.1);
  });

  it('群集:同隊(密切合作)彼此比跨隊近得多', () => {
    const list = keys(12);
    const bridges: GalaxyBridge[] = [];
    for (let team = 0; team < 3; team++) {
      const members = list.slice(team * 4, team * 4 + 4);
      for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) bridges.push(bridge(members[i], members[j], 6));
    }
    const arranged = arrangeGalaxies(list, bridges);
    const team = (key: string) => Math.floor(Number(key.slice(2)) / 4);
    let inside = 0, insideCount = 0, across = 0, acrossCount = 0;
    for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) {
      const d = distance(arranged.get(list[i])!, arranged.get(list[j])!);
      if (team(list[i]) === team(list[j])) { inside += d; insideCount++; } else { across += d; acrossCount++; }
    }
    expect(inside / insideCount).toBeLessThan(0.6 * across / acrossCount);
    noOverlap(arranged.values());
    expect(directionBias([...arranged.values()])).toBeLessThan(0.1);
  });

  it('排出交叉最少的順序:四個成環的群不交叉,星橋不穿過中樞', () => {
    const list = ['p_a', 'p_b', 'p_c', 'p_d'];
    const bridges = [bridge('p_a', 'p_c', 3), bridge('p_c', 'p_b', 3), bridge('p_b', 'p_d', 3), bridge('p_d', 'p_a', 3)];
    const arranged = arrangeGalaxies(list, bridges);
    expect(crossings(arranged, bridges)).toBe(0);
    // With 4 groups on a ring, bridges between neighbours never pass the centre.
    for (const { a, b } of bridges) {
      const p = arranged.get(a)!, q = arranged.get(b)!;
      const t = Math.max(0, Math.min(1, -(p[0] * (q[0] - p[0]) + p[1] * (q[1] - p[1])) / ((q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2)));
      expect(Math.hypot(p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]))).toBeGreaterThan(35);
    }
  });

  it('合成 20 群、隊內合作的資料:交叉比舊的「放在夥伴旁邊」少,方向不偏', () => {
    const list = keys(20);
    const bridges: GalaxyBridge[] = [];
    for (let team = 0; team < 4; team++) for (let k = 0; k < 4; k++) bridges.push(bridge(list[team * 5 + k], list[team * 5 + k + 1], 3 + k));
    bridges.push(bridge(list[0], list[10], 1), bridge(list[5], list[15], 1));
    const arranged = arrangeGalaxies(list, bridges);
    expect(crossings(arranged, bridges)).toBe(0);
    expect(directionBias([...arranged.values()])).toBeLessThan(0.05);
  });

  it('已存的位置永不移動:之後加入的群只放在空位,不覆蓋舊座標', () => {
    let positions = placeGalaxies(new Map(), ['p_a', 'p_b'], [bridge('p_a', 'p_b', 1)]);
    const original = new Map(positions);
    for (let round = 0; round < 12; round++) {
      const key = 'p_n' + String(round).padStart(2, '0');
      positions = placeGalaxies(positions, [...positions.keys(), key], [bridge('p_a', key, round + 1), bridge('p_a', 'p_b', 100)]);
      for (const [group, point] of original) expect(positions.get(group)).toEqual(point);
    }
    noOverlap(positions.values());
  });

  it('新群:沒有合作就放到最大的空白扇形;有合作就靠近合作對象的方向', () => {
    // Three groups all on the right: the widest empty sector is on the left.
    const right = new Map<string, Point2>([['p_a', [200, -120]], ['p_b', [230, 0]], ['p_c', [200, 120]]]);
    const lonely = placeGalaxies(right, ['p_a', 'p_b', 'p_c', 'p_new'], []).get('p_new')!;
    expect(lonely[0]).toBeLessThan(0);
    const partnered = placeGalaxies(right, ['p_a', 'p_b', 'p_c', 'p_new'], [bridge('p_b', 'p_new', 5)]).get('p_new')!;
    const diff = Math.abs(angle(partnered) - angle([230, 0]));
    expect(Math.min(diff, 2 * Math.PI - diff)).toBeLessThan(Math.PI / 2);
    noOverlap([...right.values(), lonely]);
    noOverlap([...right.values(), partnered]);
  });
});
