import type { OsmCoordinate, OsmNetworkSnapshot } from '../../domain/osm/osm-network.ts';
import { MinHeap } from '../../utils/min-heap.ts';

export interface GraphEdge {
  from: number;
  to: number;
  length: number;
}

export interface RouteGraph {
  nodes: Map<number, OsmCoordinate>;
  edges: Map<number, GraphEdge[]>;
}

export interface NearestRoadSegment {
  from: number;
  to: number;
  point: OsmCoordinate;
  distance: number;
  fraction: number;
}

export interface ShortestPaths {
  distances: Map<number, number>;
  previous: Map<number, number>;
}

const EXCLUDED_HIGHWAYS = new Set([
  'motorway',
  'motorway_link',
  'trunk',
  'trunk_link',
  'construction',
  'proposed',
  'raceway',
  'bus_guideway',
  'busway',
]);
const BLOCKED_ACCESS = new Set(['no', 'private', 'permit', 'customers', 'use_sidepath']);
const BLOCKED_BARRIERS = new Set([
  'wall',
  'fence',
  'retaining_wall',
  'city_wall',
  'ditch',
  'hedge',
  'block',
  'jersey_barrier',
]);
const ALLOWED_FOOT = new Set(['yes', 'designated', 'permissive']);

const EARTH_RADIUS_METERS = 6_371_000;

export function haversineMeters(a: OsmCoordinate, b: OsmCoordinate): number {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(h));
}

export function isRunnableWay(tags: Record<string, string>): boolean {
  const highway = tags.highway;
  if (!highway || EXCLUDED_HIGHWAYS.has(highway)) return false;
  return !BLOCKED_ACCESS.has(tags.foot ?? tags.access);
}

export function isRunnableNode(tags: Record<string, string> = {}): boolean {
  if (BLOCKED_ACCESS.has(tags.foot ?? tags.access)) return false;
  return !BLOCKED_BARRIERS.has(tags.barrier) || ALLOWED_FOOT.has(tags.foot);
}

export function oneWayFootDirection(tags: Record<string, string>): 1 | -1 | 0 {
  const direction = tags['oneway:foot'];
  if (direction === 'yes' || direction === '1' || direction === 'true') return 1;
  if (direction === '-1') return -1;
  return 0;
}

// TODO: Profile graph performance and consider spatial indexing or a routing engine if needed.
export function buildRouteGraph(snapshot: OsmNetworkSnapshot): RouteGraph {
  const nodes = new Map<number, OsmCoordinate>();
  const edges = new Map<number, GraphEdge[]>();

  const addEdge = (edge: GraphEdge) => {
    const list = edges.get(edge.from);
    if (list) list.push(edge);
    else edges.set(edge.from, [edge]);
  };

  for (const way of snapshot.ways) {
    if (!isRunnableWay(way.tags)) continue;
    if (way.nodes.length !== way.geometry.length) continue;

    for (let i = 0; i < way.nodes.length; i++) {
      if (!isRunnableNode(snapshot.nodeTags?.[way.nodes[i]])) continue;
      nodes.set(way.nodes[i], way.geometry[i]);
      if (i === 0) continue;

      const from = way.nodes[i - 1];
      const to = way.nodes[i];
      if (from === to || !nodes.has(from) || !nodes.has(to)) continue;
      const length = haversineMeters(way.geometry[i - 1], way.geometry[i]);
      const direction = oneWayFootDirection(way.tags);
      if (direction >= 0) addEdge({ from, to, length });
      if (direction <= 0) addEdge({ from: to, to: from, length });
    }
  }

  return { nodes, edges };
}

export function nearestRoadSegment(
  graph: RouteGraph,
  point: OsmCoordinate
): NearestRoadSegment | null {
  let best: NearestRoadSegment | null = null;
  const seen = new Set<string>();
  for (const [from, edges] of graph.edges) {
    for (const edge of edges) {
      const key = from < edge.to ? `${from}-${edge.to}` : `${edge.to}-${from}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const start = graph.nodes.get(from);
      const end = graph.nodes.get(edge.to);
      if (!start || !end) continue;
      const projection = projectPoint(point, start, end);
      const distance = haversineMeters(point, projection.point);
      if (!best || distance < best.distance) {
        best = { from, to: edge.to, ...projection, distance };
      }
    }
  }
  return best;
}

export function withSplitRouteGraphAtPoint<T>(
  source: RouteGraph,
  from: number,
  to: number,
  id: number,
  point: OsmCoordinate,
  run: () => T
): T {
  if (source.nodes.has(id) || source.edges.has(id)) throw new Error('Split node already exists');
  const originalFrom = source.edges.get(from);
  const originalTo = source.edges.get(to);
  source.nodes.set(id, point);
  source.edges.set(id, []);

  const splitDirection = (edgeFrom: number, edgeTo: number) => {
    const edges = source.edges.get(edgeFrom) ?? [];
    const matches = edges.filter((edge) => edge.to === edgeTo);
    if (matches.length === 0) return;
    source.edges.set(edgeFrom, edges.filter((edge) => edge.to !== edgeTo));
    const start = source.nodes.get(edgeFrom)!;
    const end = source.nodes.get(edgeTo)!;
    const firstLength = haversineMeters(start, point);
    const secondLength = haversineMeters(point, end);
    for (const _edge of matches) {
      source.edges.get(edgeFrom)!.push({ from: edgeFrom, to: id, length: firstLength });
      source.edges.get(id)!.push({ from: id, to: edgeTo, length: secondLength });
    }
  };
  try {
    splitDirection(from, to);
    splitDirection(to, from);
    // Keep this synchronous while the shared graph is temporarily modified.
    return run();
  } finally {
    if (originalFrom) source.edges.set(from, originalFrom);
    else source.edges.delete(from);
    if (originalTo) source.edges.set(to, originalTo);
    else source.edges.delete(to);
    source.edges.delete(id);
    source.nodes.delete(id);
  }
}

export function shortestPaths(
  graph: RouteGraph,
  source: number,
  edgeCost: (edge: GraphEdge) => number = (edge) => edge.length,
  maxCost = Infinity,
  target?: number
): ShortestPaths {
  const distances = new Map<number, number>([[source, 0]]);
  const previous = new Map<number, number>();
  const queue = new MinHeap();
  queue.push(source, 0);

  while (queue.size > 0) {
    const { id, priority } = queue.pop()!;
    if (priority > (distances.get(id) ?? Infinity)) continue;
    if (id === target) break;

    for (const edge of graph.edges.get(id) ?? []) {
      const candidate = priority + edgeCost(edge);
      if (candidate > maxCost) continue;
      if (candidate < (distances.get(edge.to) ?? Infinity)) {
        distances.set(edge.to, candidate);
        previous.set(edge.to, id);
        queue.push(edge.to, candidate);
      }
    }
  }

  return { distances, previous };
}

function projectPoint(
  point: OsmCoordinate,
  start: OsmCoordinate,
  end: OsmCoordinate
): { point: OsmCoordinate; fraction: number } {
  const wrap = (degrees: number) => ((degrees + 540) % 360) - 180;
  const scale = Math.cos(point.lat * Math.PI / 180);
  const ax = wrap(start.lon - point.lon) * scale;
  const ay = start.lat - point.lat;
  const bx = wrap(end.lon - point.lon) * scale;
  const by = end.lat - point.lat;
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const fraction = lengthSquared === 0
    ? 0
    : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared));
  return {
    point: {
      lat: start.lat + (end.lat - start.lat) * fraction,
      lon: wrap(start.lon + wrap(end.lon - start.lon) * fraction),
    },
    fraction,
  };
}

export function pathTo(paths: ShortestPaths, target: number): number[] {
  const path = [target];
  let current = target;
  while (paths.previous.has(current)) {
    current = paths.previous.get(current)!;
    path.push(current);
  }
  return path.reverse();
}

export function pathLength(graph: RouteGraph, path: number[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    total += haversineMeters(graph.nodes.get(path[i - 1])!, graph.nodes.get(path[i])!);
  }
  return total;
}
