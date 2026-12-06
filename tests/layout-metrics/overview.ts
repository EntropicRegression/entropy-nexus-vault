/**
 * Turns a galaxy-overview map into metric input, through the same code the overview draws with (worldLayout for
 * positions, bridgeCurve for the arcs). Read-only: nothing is stored. See docs/星圖排版量測.md.
 */
import type { GalaxyBridge } from '../../src/shared/galaxies';
import { arrangeGalaxies, placeGalaxies } from '../../src/shared/galaxy-layout';
import type { Point2 } from '../../src/shared/galaxy-layout';
import type { GalaxyMap } from '../../src/shared/types';
import { bridgeCurve, quadPoint } from '../../src/renderer/sky/galaxy-geometry';
import { worldLayout } from '../../src/renderer/sky/galaxy-world';
import type { LayoutInput, MetricEdge, Point } from './metrics';

export type EnabledMap = Extract<GalaxyMap, { enabled: true }>;

/** Hub radius in world pixels (galaxy-world.ts hubRadius; not exported there, kept in step by hand). */
export const hubRadius = 70;
/** Samples per drawn arc. */
const arcSteps = 24;

export interface OverviewInputs {
  /** Bridges as straight lines between group centres (what a layout change alone influences). */
  straight: LayoutInput;
  /** Bridges as the overview draws them (quadratic arcs that try to bow around other groups). */
  drawn: LayoutInput;
}

/** Metric input for a map: group circles in world pixels, the hub at the origin, bridges straight and as drawn. */
export function overviewInputs(map: EnabledMap): OverviewInputs {
  const layout = worldLayout(map);
  const placed = [...layout.groups.values()];
  const retired = new Set(map.groups.filter((group) => group.retired).map((group) => group.key));
  const circle = (group: (typeof placed)[number]) => ({ id: group.key, x: group.center.x, y: group.center.y, r: group.ring });
  // Retired groups are parked outside the belt on purpose (DESIGN.md §6.10.3): they are obstacles, not part of the
  // arrangement around the hub, so distances, angles and radii only use the visible groups.
  const nodes = placed.filter((group) => !retired.has(group.key)).map(circle);
  const obstacles = placed.filter((group) => retired.has(group.key)).map(circle);
  const hub = { id: 'hub', x: 0, y: 0, r: map.hub.length ? hubRadius : 0 };
  const straight: MetricEdge[] = [];
  const drawn: MetricEdge[] = [];
  for (const bridge of map.bridges) {
    const a = layout.groups.get(bridge.a), b = layout.groups.get(bridge.b);
    if (!a || !b) continue;
    // A retired project's bridges are hidden until hovered (DESIGN.md §6.10.3), so they are not part of the map.
    if (retired.has(bridge.a) || retired.has(bridge.b)) continue;
    straight.push({ a: bridge.a, b: bridge.b, points: [a.center, b.center] });
    const curve = bridgeCurve(a, b, bridge.weight, { x: 0, y: 0 }, placed);
    if (!curve) continue;
    const points: Point[] = [];
    for (let step = 0; step <= arcSteps; step++) points.push(quadPoint(curve.start, curve.control, curve.end, step / arcSteps));
    drawn.push({ a: bridge.a, b: bridge.b, points });
  }
  return { straight: { nodes, edges: straight, hub, obstacles }, drawn: { nodes, edges: drawn, hub, obstacles } };
}

/**
 * The same map with every group re-placed by "arrange once" (重新整理排版), as GalaxyLayoutStore.arrange does: retired
 * groups stay off the rings and only get a free spot.
 */
export function withArrangedPositions(map: EnabledMap): EnabledMap {
  const keys = map.groups.map((group) => group.key);
  const center = map.groups.find((group) => group.chiefs?.length)?.key;
  const active = map.groups.filter((group) => !group.retired && group.key !== center).map((group) => group.key);
  const pinned = new Map<string, Point2>(center ? [[center, [0, 0]]] : []);
  const positions = new Map(placeGalaxies(arrangeGalaxies(active, map.bridges, pinned), keys.filter((key) => key !== center), map.bridges));
  if (center) positions.set(center, [0, 0]);
  return { ...map, groups: map.groups.map((group) => ({ ...group, position: positions.get(group.key)! })) };
}

/** Deterministic pseudo-random numbers (mulberry32). */
export function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type SyntheticForm = 'random' | 'clustered';

const keyOf = (index: number) => 'p_' + index.toString(16).padStart(24, '0');

/**
 * A synthetic overview with `count` groups.
 * - random: positions spread uniformly over a disc, bridges between random pairs.
 * - clustered: groups in teams of about five that mostly collaborate inside the team (a few cross-team bridges), placed
 *   by the production "arrange once" algorithm — close to how the real overview builds up today.
 * Both go through worldLayout like the real map. The same (count, form, seed) always gives the same map.
 */
export function syntheticMap(count: number, form: SyntheticForm, seed = 1): EnabledMap {
  const next = random(seed * 1000 + count + (form === 'clustered' ? 500 : 0));
  const keys = Array.from({ length: count }, (_, index) => keyOf(index));
  const pairs = new Map<string, number>();
  const link = (i: number, j: number, times: number) => {
    if (i === j) return;
    const [x, y] = i < j ? [keys[i], keys[j]] : [keys[j], keys[i]];
    pairs.set(x + '|' + y, (pairs.get(x + '|' + y) ?? 0) + times);
  };
  if (form === 'random') {
    for (let k = 0; k < Math.round(count * 1.2); k++) link(Math.floor(next() * count), Math.floor(next() * count), 1 + Math.floor(next() * 6));
  } else {
    const team = (index: number) => Math.floor(index / 5);
    for (let k = 0; k < Math.round(count * 1.2); k++) {
      const i = Math.floor(next() * count);
      const inside = next() < 0.8;
      const mates = keys.map((_, j) => j).filter((j) => (team(j) === team(i)) === inside && j !== i);
      if (mates.length) link(i, mates[Math.floor(next() * mates.length)], 1 + Math.floor(next() * (inside ? 9 : 3)));
    }
  }
  const bridges: GalaxyBridge[] = [...pairs].map(([pair, count_]) => {
    const [a, b] = pair.split('|');
    return { a, b, delegations: count_, meetings: 0, dual: 0, count: count_, weight: count_ >= 10 ? 3 : count_ >= 4 ? 2 : 1 };
  });
  let positions: Map<string, Point2>;
  if (form === 'clustered') positions = arrangeGalaxies(keys, bridges);
  else {
    const radius = 100 * Math.sqrt(count);
    positions = new Map(keys.map((key) => {
      const angle = next() * 2 * Math.PI, distance = radius * Math.sqrt(next());
      return [key, [Math.cos(angle) * distance, Math.sin(angle) * distance] as Point2];
    }));
  }
  const groups = keys.map((key, index) => ({
    key, name: '合成' + index, kind: (next() < 0.2 ? 'nebula' : 'galaxy') as 'nebula' | 'galaxy', projectType: 'git' as const,
    promoted: false, retired: false, members: Array.from({ length: 1 + Math.floor(next() * 6) }, (_, m) => key + ':' + m),
    position: positions.get(key)!,
  }));
  return { enabled: true, groups, hub: ['hub'], outer: [], membership: {}, bridges };
}
