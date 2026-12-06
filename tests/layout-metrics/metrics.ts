/**
 * Layout metrics for the galaxy overview (白板 #60, docs/星圖排版量測.md). Pure functions only: the input is node
 * positions (circles) and edges (polylines); nothing here reads files or changes the production layout.
 */

export interface Point { x: number; y: number }
/** A node drawn as a circle: a group's outer ring (galaxy) or half its box width (nebula); the hub has its own radius. */
export interface MetricNode { id: string; x: number; y: number; r: number }
/** An edge between two node IDs, drawn as a polyline (2 points for a straight line, more for a sampled curve). */
export interface MetricEdge { a: string; b: string; points: Point[] }

export interface LayoutInput {
  /** Group nodes (the hub is passed separately so it is not counted as a group in distances or angles). */
  nodes: MetricNode[];
  edges: MetricEdge[];
  /** The chief hub; the angle and radius metrics are measured around it. Defaults to the origin with radius 0. */
  hub?: MetricNode;
  /**
   * Other shapes on the map that are not part of the arrangement being judged (e.g. retired groups parked outside the
   * belt): counted only when an edge passes through them.
   */
  obstacles?: MetricNode[];
}

export interface LayoutMetrics {
  groups: number;
  edges: number;
  /** Pairs of edges without a shared endpoint whose polylines cross. */
  edgeCrossings: number;
  /** (edge, node) pairs where the edge passes through a node that is not one of its ends (the hub included). */
  edgeThroughNodes: number;
  /** Smallest distance between two group centres. */
  minCenterDistance: number | null;
  /** Smallest gap between two group circles (negative = they overlap). */
  minClearance: number | null;
  /** Pairs of group circles that overlap (gap < 0). */
  overlaps: number;
  /** Around the hub: length of the mean unit vector of the group directions, 0 (balanced) … 1 (all one way). */
  directionBias: number | null;
  /** Largest empty sector around the hub, in degrees; an even ring of n groups gives 360 / n. */
  largestGapDeg: number | null;
  /** The ideal largest gap for this many groups (360 / n), for comparison. */
  idealGapDeg: number | null;
  /** Groups per quadrant around the hub: [right-down, left-down, left-up, right-up] in screen coordinates (y down). */
  quadrants: [number, number, number, number];
  /** Coefficient of variation of the distances to the hub: 0 = all on one ring. */
  radialSpread: number | null;
  /**
   * Mean distance of pairs joined by an edge ÷ mean distance of pairs that are not (user 2026-12-07 「關係密的節點離
   * 比較近」): lower = collaborators sit closer together than unrelated groups. null without both kinds of pair.
   */
  clusterRatio: number | null;
}

const EPS = 1e-9;

function orient(p: Point, q: Point, r: Point): number {
  const value = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return Math.abs(value) < EPS ? 0 : value > 0 ? 1 : -1;
}

function onSegment(p: Point, q: Point, r: Point): boolean {
  return Math.min(p.x, r.x) - EPS <= q.x && q.x <= Math.max(p.x, r.x) + EPS &&
    Math.min(p.y, r.y) - EPS <= q.y && q.y <= Math.max(p.y, r.y) + EPS;
}

/** Whether segments p1p2 and q1q2 intersect (touching counts). */
export function segmentsIntersect(p1: Point, p2: Point, q1: Point, q2: Point): boolean {
  const o1 = orient(p1, p2, q1), o2 = orient(p1, p2, q2), o3 = orient(q1, q2, p1), o4 = orient(q1, q2, p2);
  if (o1 !== o2 && o3 !== o4) return true;
  return (o1 === 0 && onSegment(p1, q1, p2)) || (o2 === 0 && onSegment(p1, q2, p2)) ||
    (o3 === 0 && onSegment(q1, p1, q2)) || (o4 === 0 && onSegment(q1, p2, q2));
}

/** Whether two polylines cross anywhere. */
export function polylinesCross(a: readonly Point[], b: readonly Point[]): boolean {
  for (let i = 0; i + 1 < a.length; i++) {
    for (let j = 0; j + 1 < b.length; j++) if (segmentsIntersect(a[i], a[i + 1], b[j], b[j + 1])) return true;
  }
  return false;
}

/** Distance from a point to segment pq. */
export function pointSegmentDistance(point: Point, p: Point, q: Point): number {
  const dx = q.x - p.x, dy = q.y - p.y;
  const length = dx * dx + dy * dy;
  const t = length < EPS ? 0 : Math.max(0, Math.min(1, ((point.x - p.x) * dx + (point.y - p.y) * dy) / length));
  return Math.hypot(point.x - (p.x + t * dx), point.y - (p.y + t * dy));
}

/** Smallest distance from a point to a polyline. */
export function pointPolylineDistance(point: Point, line: readonly Point[]): number {
  if (line.length === 1) return Math.hypot(point.x - line[0].x, point.y - line[0].y);
  let least = Infinity;
  for (let i = 0; i + 1 < line.length; i++) least = Math.min(least, pointSegmentDistance(point, line[i], line[i + 1]));
  return least;
}

/** Edges crossing each other; edges that share an endpoint are never counted (they meet at the node by design). */
export function edgeCrossings(edges: readonly MetricEdge[]): number {
  let count = 0;
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const e = edges[i], f = edges[j];
      if (e.a === f.a || e.a === f.b || e.b === f.a || e.b === f.b) continue;
      if (polylinesCross(e.points, f.points)) count++;
    }
  }
  return count;
}

/** Edges passing through the circle of a node that is not one of their ends. */
export function edgeThroughNodes(edges: readonly MetricEdge[], nodes: readonly MetricNode[]): number {
  let count = 0;
  for (const edge of edges) {
    for (const node of nodes) {
      if (node.id === edge.a || node.id === edge.b) continue;
      if (pointPolylineDistance(node, edge.points) < node.r) count++;
    }
  }
  return count;
}

/** Angles of the groups around the hub, radians in [0, 2π), screen coordinates (y grows downwards). */
function anglesAround(nodes: readonly MetricNode[], hub: Point): number[] {
  return nodes.filter((node) => Math.hypot(node.x - hub.x, node.y - hub.y) > EPS)
    .map((node) => (Math.atan2(node.y - hub.y, node.x - hub.x) + 2 * Math.PI) % (2 * Math.PI));
}

export function measureLayout({ nodes, edges, hub = { id: 'hub', x: 0, y: 0, r: 0 }, obstacles = [] }: LayoutInput): LayoutMetrics {
  let minCenterDistance: number | null = null;
  let minClearance: number | null = null;
  let overlaps = 0;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const distance = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
      const gap = distance - nodes[i].r - nodes[j].r;
      minCenterDistance = minCenterDistance === null ? distance : Math.min(minCenterDistance, distance);
      minClearance = minClearance === null ? gap : Math.min(minClearance, gap);
      if (gap < 0) overlaps++;
    }
  }
  const angles = anglesAround(nodes, hub);
  let directionBias: number | null = null;
  let largestGapDeg: number | null = null;
  const quadrants: [number, number, number, number] = [0, 0, 0, 0];
  if (angles.length) {
    const sx = angles.reduce((sum, angle) => sum + Math.cos(angle), 0), sy = angles.reduce((sum, angle) => sum + Math.sin(angle), 0);
    directionBias = Math.hypot(sx, sy) / angles.length;
    const sorted = [...angles].sort((x, y) => x - y);
    let gap = sorted[0] + 2 * Math.PI - sorted[sorted.length - 1];
    for (let i = 1; i < sorted.length; i++) gap = Math.max(gap, sorted[i] - sorted[i - 1]);
    largestGapDeg = gap * 180 / Math.PI;
    for (const angle of angles) quadrants[Math.min(3, Math.floor(angle / (Math.PI / 2)))]++;
  }
  const radii = nodes.map((node) => Math.hypot(node.x - hub.x, node.y - hub.y));
  let radialSpread: number | null = null;
  if (radii.length) {
    const mean = radii.reduce((sum, value) => sum + value, 0) / radii.length;
    const deviation = Math.sqrt(radii.reduce((sum, value) => sum + (value - mean) ** 2, 0) / radii.length);
    radialSpread = mean > EPS ? deviation / mean : 0;
  }
  const pairKey = (a: string, b: string) => (a < b ? a + '|' + b : b + '|' + a);
  const linked = new Set(edges.map(({ a, b }) => pairKey(a, b)));
  let joined = 0, joinedCount = 0, apart = 0, apartCount = 0;
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
    if (linked.has(pairKey(nodes[i].id, nodes[j].id))) { joined += d; joinedCount++; } else { apart += d; apartCount++; }
  }
  const clusterRatio = joinedCount && apartCount && apart > 0 ? (joined / joinedCount) / (apart / apartCount) : null;
  return {
    groups: nodes.length, edges: edges.length,
    edgeCrossings: edgeCrossings(edges),
    edgeThroughNodes: edgeThroughNodes(edges, [...nodes, ...obstacles, ...(hub.r > 0 ? [hub] : [])]),
    minCenterDistance, minClearance, overlaps, directionBias, largestGapDeg,
    idealGapDeg: angles.length ? 360 / angles.length : null, quadrants, radialSpread, clusterRatio,
  };
}
