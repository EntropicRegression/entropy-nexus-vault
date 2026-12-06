/**
 * Galaxy positions on the overview plane (DESIGN.md §6.10, ring layout 白板 #59 2026-12-06). Units are abstract:
 * `spacing` is the distance between two neighbouring groups; the hub sits at the origin. Placed groups never move; only
 * an explicit "arrange once" does.
 *
 * Arrange once puts every group on one ring around the hub (several rings when there are many; the groups that
 * collaborate most sit on the inner ring), evenly spaced so nothing piles up on one side. The order around the ring is
 * chosen by a deterministic local search that keeps collaborators next to each other and avoids bridges crossing each
 * other or cutting through the hub or another group. A group added later goes into the free spot nearest its strongest
 * collaborators, or, without any, into the middle of the widest empty sector around the hub.
 */
import { hashNodeId } from './crystal-layout';
import type { GalaxyBridge } from './galaxies';

export type Point2 = [number, number];

export const galaxyLayout = {
  /** Distance between two neighbouring groups (world: 260px). */
  spacing: 100,
  /** Groups closer than this (× spacing) count as overlapping. */
  minGap: 0.9,
  /** Kept for compatibility with older callers; the ring layout does not use it. */
  directions: 12,
  /** Rings tried for a new group before giving up and using the last candidate. */
  rings: 12,
  /**
   * Room per group along a ring and between rings. 115 units = 299px, more than the widest pair the overview keeps
   * apart (two 210px galaxies + 24px gap + a 46px nameplate = 280px), so worldLayout's separation leaves rings intact.
   */
  slot: 115,
  /** Radius of the smallest ring. */
  firstRing: 150,
  /** Distance between rings. */
  ringGap: 135,
  /** Up to this many groups share one ring; more are spread over several rings. */
  singleRingMax: 16,
  /** Directions tried per ring when placing a new group. */
  placeSteps: 72,
  /**
   * Extra room per group (× slot) shared out to the gaps between groups that collaborate little, so close
   * collaborators cluster (user 2026-12-07). 0 would space every ring evenly.
   */
  clusterRoom: 0.9,
  /** Spring steps of the cluster pass after the ring order is chosen. */
  clusterSteps: 300,
} as const;

const round = (value: number) => Math.round(value * 100) / 100;
const TAU = 2 * Math.PI;

function collaboration(bridges: readonly GalaxyBridge[]) {
  const weights = new Map<string, Map<string, number>>();
  for (const { a, b, count } of bridges) {
    weights.set(a, new Map(weights.get(a)).set(b, count));
    weights.set(b, new Map(weights.get(b)).set(a, count));
  }
  return weights;
}

/** Radii of the rings for `count` groups, and how many groups each ring holds (inner first). */
export function ringPlan(count: number): { radius: number; size: number }[] {
  const { slot, firstRing, ringGap, singleRingMax } = galaxyLayout;
  if (count <= 0) return [];
  if (count <= singleRingMax) return [{ radius: Math.max(firstRing, count * slot / TAU), size: count }];
  const rings: { radius: number; size: number }[] = [];
  let left = count;
  for (let ring = 0; left > 0; ring++) {
    const radius = Math.max(firstRing, singleRingMax * slot / TAU * 0.6) + ring * ringGap;
    const size = Math.min(left, Math.floor(TAU * radius / slot));
    rings.push({ radius, size });
    left -= size;
  }
  return rings;
}

// --- geometry used by the cost ------------------------------------------------------------------------------------

function orient(p: Point2, q: Point2, r: Point2): number {
  const value = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return Math.abs(value) < 1e-9 ? 0 : value > 0 ? 1 : -1;
}

function cross(p1: Point2, p2: Point2, q1: Point2, q2: Point2): boolean {
  return orient(p1, p2, q1) * orient(p1, p2, q2) < 0 && orient(q1, q2, p1) * orient(q1, q2, p2) < 0;
}

/** Squared distance from (px, py) to segment (ax, ay)–(bx, by). */
function segmentDistance2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length < 1e-9 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length));
  const ex = px - (ax + t * dx), ey = py - (ay + t * dy);
  return ex * ex + ey * ey;
}

/** Hub (70px) and group (≈ 75px ring) radii in abstract units, with a little margin. */
const hubClear = 35;
const groupClear = 35;

/** Edges by node index (the arrangement works on indices and coordinate arrays to stay fast for 40+ groups). */
interface Edge { a: number; b: number; weight: number }

/** Lower is better: crossings first, then bridges through the hub or another group, then (weighted) bridge length. */
function cost(xs: Float64Array, ys: Float64Array, edges: readonly Edge[]): number {
  let crossings = 0, through = 0, length = 0;
  const n = xs.length;
  const hub2 = hubClear * hubClear, group2 = groupClear * groupClear;
  for (let i = 0; i < edges.length; i++) {
    const { a, b, weight } = edges[i];
    const ax = xs[a], ay = ys[a], bx = xs[b], by = ys[b];
    length += weight * Math.hypot(ax - bx, ay - by) / galaxyLayout.spacing;
    if (segmentDistance2(0, 0, ax, ay, bx, by) < hub2) through++;
    const minX = Math.min(ax, bx) - groupClear, maxX = Math.max(ax, bx) + groupClear;
    const minY = Math.min(ay, by) - groupClear, maxY = Math.max(ay, by) + groupClear;
    for (let k = 0; k < n; k++) {
      if (k === a || k === b) continue;
      const kx = xs[k], ky = ys[k];
      if (kx < minX || kx > maxX || ky < minY || ky > maxY) continue;
      if (segmentDistance2(kx, ky, ax, ay, bx, by) < group2) through++;
    }
    for (let j = i + 1; j < edges.length; j++) {
      const f = edges[j];
      if (f.a === a || f.a === b || f.b === a || f.b === b) continue;
      const p: Point2 = [ax, ay], q: Point2 = [bx, by], r: Point2 = [xs[f.a], ys[f.a]], s: Point2 = [xs[f.b], ys[f.b]];
      if (Math.max(r[0], s[0]) < minX || Math.min(r[0], s[0]) > maxX || Math.max(r[1], s[1]) < minY || Math.min(r[1], s[1]) > maxY) continue;
      if (cross(p, q, r, s)) crossings++;
    }
  }
  return crossings * 1000 + through * 300 + length;
}

// --- ring arrangement ---------------------------------------------------------------------------------------------

/**
 * Coordinates for groups (by index) in this circular order, each on its ring, rotated to follow the order. Spacing is
 * not even (user 2026-12-07: 「關係密的節點離比較近,有點像群集的感覺」): every neighbour pair keeps at least one
 * slot, and a pool of extra room (clusterRoom × slot per group) goes to the gaps between groups that collaborate
 * little, so close collaborators form tight clusters with clear space between clusters. `affinity` holds bridge counts
 * (n × n); `place` is scratch space (index → position in the order).
 */
function ringPositions(order: readonly number[], ringOf: Int32Array, plan: readonly { radius: number; size: number }[],
  affinity: Float64Array, xs: Float64Array, ys: Float64Array, place: Int32Array) {
  const n = order.length;
  const { slot, ringGap, clusterRoom } = galaxyLayout;
  for (let index = 0; index < n; index++) place[order[index]] = index;
  let inner = 0;
  plan.forEach((_, ring) => {
    const members: number[] = [];
    for (const node of order) if (ringOf[node] === ring) members.push(node);
    const m = members.length;
    if (!m) return;
    // Gap after each member: one slot, plus a share of the pool that grows as the pair's collaboration shrinks.
    const looseness = new Float64Array(m);
    let looseTotal = 0;
    for (let k = 0; k < m; k++) {
      const count = m > 1 ? affinity[members[k] * n + members[(k + 1) % m]] : 0;
      looseness[k] = 1 / (1 + count) ** 2;
      looseTotal += looseness[k];
    }
    const pool = m * slot * clusterRoom;
    const circumference = m * slot + pool;
    const radius = Math.max(galaxyLayout.firstRing, circumference / TAU, inner ? inner + ringGap : 0);
    inner = radius;
    const share = new Float64Array(m);
    for (let k = 1; k < m; k++) share[k] = share[k - 1] + (slot + pool * looseness[k - 1] / looseTotal) / circumference;
    // Rotate so the members sit near where they would on a single ring in this order.
    let sx = 0, sy = 0;
    for (let k = 0; k < m; k++) {
      const angle = -Math.PI / 2 + TAU * place[members[k]] / n - TAU * share[k];
      sx += Math.cos(angle); sy += Math.sin(angle);
    }
    const start = Math.hypot(sx, sy) < 1e-9 ? -Math.PI / 2 + TAU * place[members[0]] / n : Math.atan2(sy, sx);
    for (let k = 0; k < m; k++) {
      const angle = start + TAU * share[k];
      xs[members[k]] = round(Math.cos(angle) * radius);
      ys[members[k]] = round(Math.sin(angle) * radius);
    }
  });
}

/**
 * Cluster pass (user 2026-12-07): starting from the ring, a fixed number of spring steps pull collaborators together
 * (stronger for more collaboration), keep every pair at least one slot apart, softly hold groups around the ring
 * radius (never inside the hub's room), and re-centre the whole map on the hub after every step so it never drifts to
 * one side. Deterministic: same input, same steps, same result.
 */
/** A bridge to a pinned group (e.g. the chief's project at the centre): pulls node `i` towards the fixed point. */
interface Anchor { i: number; x: number; y: number; weight: number }

function clusterPass(xs: Float64Array, ys: Float64Array, edges: readonly Edge[], targetRadius: number, anchors: readonly Anchor[] = []) {
  const n = xs.length;
  const { slot, firstRing, clusterSteps } = galaxyLayout;
  const dx = new Float64Array(n), dy = new Float64Array(n);
  for (let step = 0; step < clusterSteps; step++) {
    const cool = 1 - step / clusterSteps;
    dx.fill(0); dy.fill(0);
    // Springs along bridges: pull towards one slot apart, harder for more collaboration.
    for (const { a, b, weight } of edges) {
      const ex = xs[b] - xs[a], ey = ys[b] - ys[a];
      const d = Math.hypot(ex, ey) || 1e-6;
      if (d <= slot) continue;
      const pull = 0.06 * weight * (d - slot) / d;
      dx[a] += ex * pull; dy[a] += ey * pull; dx[b] -= ex * pull; dy[b] -= ey * pull;
    }
    // Bridges to pinned groups pull their partners towards them (the pinned group itself never moves).
    for (const { i, x, y, weight } of anchors) {
      const ex = x - xs[i], ey = y - ys[i];
      const d = Math.hypot(ex, ey) || 1e-6;
      if (d <= slot) continue;
      const pull = 0.06 * weight * (d - slot) / d;
      dx[i] += ex * pull; dy[i] += ey * pull;
    }
    // Every pair: gentle push apart, so unrelated groups leave room between clusters.
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const ex = xs[j] - xs[i], ey = ys[j] - ys[i];
      const d = Math.hypot(ex, ey) || 1e-6;
      const push = 1800 / (d * d) / d;
      dx[i] -= ex * push; dy[i] -= ey * push; dx[j] += ex * push; dy[j] += ey * push;
    }
    // Soft hold around the ring radius.
    for (let i = 0; i < n; i++) {
      const r = Math.hypot(xs[i], ys[i]) || 1e-6;
      const hold = 0.02 * (targetRadius - r) / r;
      dx[i] += xs[i] * hold; dy[i] += ys[i] * hold;
    }
    const limit = 12 * cool + 1;
    let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) {
      const length = Math.hypot(dx[i], dy[i]);
      const scale = length > limit ? limit / length : 1;
      xs[i] += dx[i] * scale; ys[i] += dy[i] * scale;
      cx += xs[i]; cy += ys[i];
    }
    // Re-centre on the hub so the map stays balanced around it.
    cx /= n; cy /= n;
    for (let i = 0; i < n; i++) { xs[i] -= cx; ys[i] -= cy; }
    separate(xs, ys, slot, firstRing);
  }
  for (let pass = 0; pass < 30; pass++) if (!separate(xs, ys, slot, firstRing)) break;
  for (let i = 0; i < n; i++) { xs[i] = round(xs[i]); ys[i] = round(ys[i]); }
}

/** Pushes overlapping pairs apart and groups out of the hub's room; returns whether anything moved. */
function separate(xs: Float64Array, ys: Float64Array, gap: number, hubRoom: number): boolean {
  const n = xs.length;
  let moved = false;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const ex = xs[j] - xs[i], ey = ys[j] - ys[i];
    let d = Math.hypot(ex, ey);
    if (d >= gap) continue;
    const ux = d > 1e-6 ? ex / d : Math.cos(i + j), uy = d > 1e-6 ? ey / d : Math.sin(i + j);
    if (d < 1e-6) d = 0;
    const push = (gap - d) / 2 + 0.01;
    xs[i] -= ux * push; ys[i] -= uy * push; xs[j] += ux * push; ys[j] += uy * push;
    moved = true;
  }
  for (let i = 0; i < n; i++) {
    const r = Math.hypot(xs[i], ys[i]);
    if (r >= hubRoom) continue;
    const ux = r > 1e-6 ? xs[i] / r : Math.cos(i), uy = r > 1e-6 ? ys[i] / r : Math.sin(i);
    xs[i] = ux * (hubRoom + 0.01); ys[i] = uy * (hubRoom + 0.01);
    moved = true;
  }
  return moved;
}

/** "Arrange once": every group on rings around the hub, from scratch; deterministic for the same groups and bridges. */
export function arrangeGalaxies(keys: readonly string[], bridges: readonly GalaxyBridge[],
  pinned: ReadonlyMap<string, Point2> = new Map()): Map<string, Point2> {
  const list = [...new Set(keys)].sort();
  if (!list.length) return new Map();
  const indexOf = new Map(list.map((key, index) => [key, index]));
  const usable = bridges.filter(({ a, b }) => indexOf.has(a) && indexOf.has(b) && a !== b);
  const weights = collaboration(usable);
  const edges: Edge[] = usable.map(({ a, b, count }) => ({ a: indexOf.get(a)!, b: indexOf.get(b)!, weight: 1 + Math.log2(Math.max(1, count)) }));
  const affinity = new Float64Array(list.length * list.length);
  for (const { a, b, count } of usable) {
    const i = indexOf.get(a)!, j = indexOf.get(b)!;
    affinity[i * list.length + j] += count;
    affinity[j * list.length + i] += count;
  }
  const total = (key: string) => [...(weights.get(key)?.values() ?? [])].reduce((sum, value) => sum + value, 0);

  // Inner rings for the groups that collaborate most (ties by key).
  const plan = ringPlan(list.length);
  const ranked = [...list].sort((x, y) => total(y) - total(x) || (x < y ? -1 : 1));
  const ringOf = new Int32Array(list.length);
  let next = 0;
  plan.forEach(({ size }, ring) => { for (let k = 0; k < size; k++) ringOf[indexOf.get(ranked[next++])!] = ring; });

  // Starting order: grow a chain from the most collaborative group, each next group placed right after its strongest
  // partner already in the chain; groups without bridges follow by key.
  const chain: string[] = [];
  const placed = new Set<string>();
  while (chain.length < list.length) {
    let best: string | null = null, bestWeight = -1, after: string | null = null;
    for (const key of ranked) {
      if (placed.has(key)) continue;
      let weight = 0, partner: string | null = null, partnerWeight = 0;
      for (const [other, count] of weights.get(key) ?? []) {
        if (!placed.has(other)) continue;
        weight += count;
        if (count > partnerWeight || (count === partnerWeight && partner !== null && other < partner)) { partner = other; partnerWeight = count; }
      }
      if (!placed.size) weight = total(key);
      if (weight > bestWeight) { best = key; bestWeight = weight; after = partner; }
    }
    const key = best!;
    placed.add(key);
    if (after === null) chain.push(key);
    else chain.splice(chain.indexOf(after) + 1, 0, key);
  }
  let order = chain.map((key) => indexOf.get(key)!);

  // Local search: swap two groups, or move one group to another place in the order, while that lowers the cost.
  // Deterministic (fixed scan order, first improvement kept).
  const n = list.length;
  const xs = new Float64Array(n), ys = new Float64Array(n), place = new Int32Array(n);
  const bestX = new Float64Array(n), bestY = new Float64Array(n);
  ringPositions(order, ringOf, plan, affinity, xs, ys, place);
  let currentCost = cost(xs, ys, edges);
  bestX.set(xs); bestY.set(ys);
  const attempt = (candidate: number[]) => {
    ringPositions(candidate, ringOf, plan, affinity, xs, ys, place);
    const candidateCost = cost(xs, ys, edges);
    if (candidateCost >= currentCost - 1e-9) return false;
    order = candidate;
    currentCost = candidateCost;
    bestX.set(xs); bestY.set(ys);
    return true;
  };
  // Every swap and move is tried each pass; with index arrays this arranges 40 groups in about 0.1–0.2 s.
  if (edges.length) {
    for (let pass = 0; pass < 40; pass++) {
      let improved = false;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          if (i === j) continue;
          if (i < j) {
            const swapped = [...order];
            [swapped[i], swapped[j]] = [swapped[j], swapped[i]];
            if (attempt(swapped)) { improved = true; continue; }
          }
          const moved = [...order];
          moved.splice(j, 0, ...moved.splice(i, 1));
          if (attempt(moved)) improved = true;
        }
      }
      if (!improved) break;
    }
  }
  // Cluster pass from the ring, around the outer ring's radius.
  const outer = plan.reduce((most, { radius }) => Math.max(most, radius), 0);
  // Groups pinned in place (the chief's project at the centre, user 2026-12-07) are not arranged but still attract
  // the groups they collaborate with.
  const anchors: Anchor[] = [];
  for (const { a, b, count } of bridges) {
    const [free, fixed] = indexOf.has(a) && pinned.has(b) ? [a, b] : indexOf.has(b) && pinned.has(a) ? [b, a] : [null, null];
    if (!free || !fixed) continue;
    const [x, y] = pinned.get(fixed)!;
    anchors.push({ i: indexOf.get(free)!, x, y, weight: 1 + Math.log2(Math.max(1, count)) });
  }
  if (edges.length || anchors.length) clusterPass(bestX, bestY, edges, Math.max(galaxyLayout.firstRing, outer * 0.85), anchors);
  return new Map(list.map((key, index) => [key, [bestX[index], bestY[index]] as Point2]));
}

// --- placing new groups -------------------------------------------------------------------------------------------

function free(point: Point2, placed: Iterable<Point2>): boolean {
  const limit = galaxyLayout.slot * 0.95;
  // The hub at the origin keeps its own space.
  if (Math.hypot(point[0], point[1]) < galaxyLayout.firstRing * 0.95) return false;
  for (const [x, y] of placed) if (Math.hypot(point[0] - x, point[1] - y) < limit) return false;
  return true;
}

const angleOf = (point: Point2) => Math.atan2(point[1], point[0]);
const angleBetween = (x: number, y: number) => { const d = Math.abs(x - y) % TAU; return d > Math.PI ? TAU - d : d; };

/** A free spot for one new group: next to its collaborators' direction, else in the widest empty sector; inner rings first. */
function placeOne(key: string, positions: ReadonlyMap<string, Point2>, weights: ReadonlyMap<string, ReadonlyMap<string, number>>): Point2 {
  const { firstRing, ringGap, rings, placeSteps } = galaxyLayout;
  const placed = [...positions.values()];
  let sx = 0, sy = 0;
  for (const [other, count] of weights.get(key) ?? []) {
    const point = positions.get(other);
    if (!point) continue;
    const angle = angleOf(point);
    sx += Math.cos(angle) * count; sy += Math.sin(angle) * count;
  }
  const partnerAngle = Math.hypot(sx, sy) > 1e-9 ? Math.atan2(sy, sx) : null;
  const angles = placed.map(angleOf);
  // Distance to the nearest placed group around the hub: large in the middle of an empty sector.
  const emptiness = (angle: number) => angles.length ? Math.min(...angles.map((other) => angleBetween(angle, other))) : Math.PI;
  const outerMost = placed.reduce((most, [x, y]) => Math.max(most, Math.hypot(x, y)), 0);
  const startOffset = 2 * Math.PI * (hashNodeId(key) % 3600) / 3600;
  let best: { point: Point2; score: number } | null = null;
  let last: Point2 = [0, -firstRing];
  for (let ring = 0; ring < rings + Math.ceil(outerMost / ringGap); ring++) {
    const radius = firstRing + ring * ringGap;
    for (let step = 0; step < placeSteps; step++) {
      const angle = startOffset + TAU * step / placeSteps;
      const point: Point2 = [round(Math.cos(angle) * radius), round(Math.sin(angle) * radius)];
      last = point;
      if (!free(point, placed)) continue;
      const direction = partnerAngle === null ? -emptiness(angle) / Math.PI : angleBetween(angle, partnerAngle) / Math.PI;
      const score = direction + ring * 0.35;
      // Moving out one ring costs as much as being 63° further from the wanted direction.
      if (!best || score < best.score - 1e-9) best = { point, score };
    }
  }
  return best?.point ?? last;
}

/**
 * Positions for groups not placed yet. Existing positions are returned unchanged. With nothing placed yet, the groups
 * are arranged on rings around the hub (as "arrange once"); otherwise new groups are placed one by one, the most
 * collaborative first (then by key), next to their collaborators or in the widest empty sector.
 */
export function placeGalaxies(existing: ReadonlyMap<string, Point2>, keys: readonly string[],
  bridges: readonly GalaxyBridge[]): Map<string, Point2> {
  const positions = new Map(existing);
  const pending = [...new Set(keys)].filter((key) => !positions.has(key));
  if (!pending.length) return positions;
  if (!keys.some((key) => positions.has(key)) && !positions.size) {
    for (const [key, point] of arrangeGalaxies(pending, bridges)) positions.set(key, point);
    return positions;
  }
  const weights = collaboration(bridges);
  const total = (key: string) => [...(weights.get(key)?.values() ?? [])].reduce((sum, value) => sum + value, 0);
  pending.sort((x, y) => total(y) - total(x) || (x < y ? -1 : 1));
  for (const key of pending) positions.set(key, placeOne(key, positions, weights));
  return positions;
}
