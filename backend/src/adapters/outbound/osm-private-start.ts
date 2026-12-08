import type { OsmCoordinate, OsmHighwayWay } from '../../domain/osm/osm-network.ts';
import {
  haversineMeters,
  isRunnableNode,
  isRunnableWay,
  oneWayFootDirection,
  type RouteGraph,
} from './osm-route-graph.ts';

const MAX_PRIVATE_START_DISTANCE_METERS = 10;

export interface PrivateStartConnector {
  distance: number;
  paths: Array<{ path: OsmCoordinate[]; node: number }>;
}

export function privateStartConnector(
  ways: OsmHighwayWay[],
  nodeTags: Record<number, Record<string, string>> | undefined,
  graph: RouteGraph,
  start: OsmCoordinate
): PrivateStartConnector | null {
  let match: { way: OsmHighwayWay; segment: number; point: OsmCoordinate; distance: number } | null = null;
  for (const way of ways) {
    const access = way.tags.foot ?? way.tags.access;
    if (access !== 'private' || !isRunnableWay({ ...way.tags, foot: 'yes', access: 'yes' })) continue;
    if (oneWayFootDirection(way.tags) !== 0) continue;
    if (way.nodes.length !== way.geometry.length) continue;
    for (let i = 0; i + 1 < way.geometry.length; i++) {
      const point = closestPoint(start, way.geometry[i], way.geometry[i + 1]);
      const distance = haversineMeters(start, point);
      if (distance <= MAX_PRIVATE_START_DISTANCE_METERS && (!match || distance < match.distance)) {
        match = { way, segment: i, point, distance };
      }
    }
  }
  if (!match) return null;

  const { way, segment, point } = match;
  const paths: Array<{ path: OsmCoordinate[]; node: number }> = [];
  for (const direction of [-1, 1]) {
    const path = [point];
    for (let i = direction === -1 ? segment : segment + 1; i >= 0 && i < way.nodes.length; i += direction) {
      if (!isRunnableNode(nodeTags?.[way.nodes[i]])) break;
      const coordinate = way.geometry[i];
      if (haversineMeters(path[path.length - 1], coordinate) > 0.001) path.push(coordinate);
      if (graph.edges.has(way.nodes[i])) {
        paths.push({ path, node: way.nodes[i] });
        break;
      }
    }
  }
  paths.sort((a, b) => distanceOf(a.path) - distanceOf(b.path));
  return { distance: match.distance, paths };
}

function distanceOf(path: OsmCoordinate[]): number {
  return path.slice(1).reduce((sum, point, i) => sum + haversineMeters(path[i], point), 0);
}

function closestPoint(start: OsmCoordinate, a: OsmCoordinate, b: OsmCoordinate): OsmCoordinate {
  const wrap = (degrees: number) => ((degrees + 540) % 360) - 180;
  const scale = Math.cos(start.lat * Math.PI / 180);
  const ax = wrap(a.lon - start.lon) * scale;
  const ay = a.lat - start.lat;
  const bx = wrap(b.lon - start.lon) * scale;
  const by = b.lat - start.lat;
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const fraction = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared));
  return { lat: a.lat + (b.lat - a.lat) * fraction, lon: wrap(a.lon + wrap(b.lon - a.lon) * fraction) };
}
