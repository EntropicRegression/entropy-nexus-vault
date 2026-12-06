import { describe, expect, it } from 'vitest';
import { edgeCrossings, edgeThroughNodes, measureLayout, segmentsIntersect } from './metrics';
import type { MetricNode } from './metrics';
import { overviewInputs, syntheticMap } from './overview';

const node = (id: string, x: number, y: number, r = 10): MetricNode => ({ id, x, y, r });
const line = (a: MetricNode, b: MetricNode) => ({ a: a.id, b: b.id, points: [{ x: a.x, y: a.y }, { x: b.x, y: b.y }] });

describe('星圖排版量測(白板 #60,docs/星圖排版量測.md)', () => {
  it('線段相交:交叉、相接算;平行、分開不算', () => {
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 })).toBe(true);
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 })).toBe(true);
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 5 }, { x: 10, y: 5 })).toBe(false);
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 6, y: 0 }, { x: 10, y: 0 })).toBe(false);
  });

  it('邊交叉只算不共端點的兩條;穿過節點不算自己的兩端', () => {
    const a = node('a', 0, 0), b = node('b', 100, 100), c = node('c', 0, 100), d = node('d', 100, 0), m = node('m', 50, 52);
    expect(edgeCrossings([line(a, b), line(c, d)])).toBe(1);
    expect(edgeCrossings([line(a, b), line(a, c)])).toBe(0);
    expect(edgeThroughNodes([line(a, b)], [a, b, m])).toBe(1);
    expect(edgeThroughNodes([line(a, c)], [a, b, c, m])).toBe(0);
  });

  it('距離、重疊與以中樞為圓心的分布', () => {
    const ring = Array.from({ length: 8 }, (_, i) => node('r' + i, 300 * Math.cos(i * Math.PI / 4), 300 * Math.sin(i * Math.PI / 4), 50));
    const even = measureLayout({ nodes: ring, edges: [] });
    expect(even.directionBias).toBeCloseTo(0, 6);
    expect(even.largestGapDeg).toBeCloseTo(45, 6);
    expect(even.idealGapDeg).toBe(45);
    expect(even.radialSpread).toBeCloseTo(0, 6);
    expect(even.quadrants).toEqual([2, 2, 2, 2]);
    expect(even.overlaps).toBe(0);

    const oneSide = measureLayout({ nodes: [node('a', 100, 0, 60), node('b', 200, 10, 60), node('c', 150, -20, 60)], edges: [] });
    expect(oneSide.directionBias).toBeGreaterThan(0.95);
    expect(oneSide.largestGapDeg).toBeGreaterThan(300);
    expect(oneSide.overlaps).toBe(3);
    expect(oneSide.minClearance).toBeLessThan(0);
  });

  it('群集比:有連線的一對比沒有連線的近,數字就小於 1', () => {
    const a = node('a', 0, 0), b = node('b', 50, 0), c = node('c', 500, 0);
    expect(measureLayout({ nodes: [a, b, c], edges: [line(a, b)] }).clusterRatio).toBeCloseTo(50 / ((500 + 450) / 2), 6);
    expect(measureLayout({ nodes: [a, b], edges: [] }).clusterRatio).toBeNull();
  });

  it('中樞與障礙物(退役群)也算進「穿過節點」,但不算進距離與角度', () => {
    const a = node('a', -200, 0), b = node('b', 200, 0);
    const metrics = measureLayout({ nodes: [a, b], edges: [line(a, b)], hub: node('hub', 0, 0, 70), obstacles: [node('x', 100, 5, 20)] });
    expect(metrics.edgeThroughNodes).toBe(2);
    expect(metrics.groups).toBe(2);
  });

  it('合成資料可重現:同樣的參數得到同樣的量測', () => {
    const first = overviewInputs(syntheticMap(20, 'clustered', 3));
    const again = overviewInputs(syntheticMap(20, 'clustered', 3));
    expect(measureLayout(first.drawn)).toEqual(measureLayout(again.drawn));
    expect(first.drawn.nodes).toHaveLength(20);
  });
});
