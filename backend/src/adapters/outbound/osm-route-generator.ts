import {
  RouteNetworkNotAvailableError,
  RouteNotFoundError,
  type GeneratedRoute,
  type RouteCoordinate,
  type RouteGenerator,
} from '../../application/ports/inbound/route-generator.ts';
import {
  buildRouteGraph,
  haversineMeters,
  nearestRoadSegment,
  pathLength,
  pathTo,
  shortestPaths,
  withSplitRouteGraphAtPoint,
  type RouteGraph,
} from './osm-route-graph.ts';
import type { OsmNetworkRepository } from '../../application/ports/outbound/osm-network-repository.ts';
import type { OsmHighwayWay, OsmNetworkSnapshot } from '../../domain/osm/osm-network.ts';
import { privateStartConnector } from './osm-private-start.ts';

export const DEFAULT_TARGET_DISTANCE_METERS = 5000;
const DISTANCE_TOLERANCE = 0.1;
const MAX_START_SNAP_METERS = 500;
const REUSE_PENALTY = 5;
const MAX_VALID_CANDIDATES = 12;

interface RouteCandidate {
  route: GeneratedRoute;
  score: number;
}

export class OsmRouteGenerator implements RouteGenerator {
  private constructor(
    private readonly random: () => number,
    private readonly graph: RouteGraph,
    private readonly ways: OsmHighwayWay[],
    private readonly nodeTags: Record<number, Record<string, string>> | undefined
  ) {}

  static async create(
    repository: OsmNetworkRepository,
    random: () => number = Math.random
  ): Promise<OsmRouteGenerator> {
    const snapshot = await repository.load();
    if (!snapshot) throw new RouteNetworkNotAvailableError('OSM network has not been imported yet');
    if (snapshot.nodeTags === undefined) {
      throw new RouteNetworkNotAvailableError(
        'OSM network lacks node access data. Run bun run import:osm from the backend directory to refresh it.'
      );
    }
    return new OsmRouteGenerator(
      random,
      buildUsableGraph(snapshot),
      snapshot.ways,
      snapshot.nodeTags
    );
  }

  async execute(
    startPoint: RouteCoordinate,
    targetDistanceMeters = DEFAULT_TARGET_DISTANCE_METERS
  ): Promise<GeneratedRoute> {
    const publicStart = nearestRoadSegment(this.graph, startPoint);
    const privateStart = privateStartConnector(this.ways, this.nodeTags, this.graph, startPoint);

    if (privateStart && (!publicStart || privateStart.distance < publicStart.distance)) {
      if (privateStart.paths.length === 0) {
        throw new RouteNotFoundError('The private road at the starting location is not connected to a walkable road. Try another location.');
      }
      let best: RouteCandidate | null = null;
      for (const connector of privateStart.paths) {
        const candidate = generateRoute(
          this.graph,
          connector.node,
          connector.path,
          targetDistanceMeters,
          this.random
        );
        if (candidate && (!best || candidate.score < best.score)) best = candidate;
      }
      if (best) return best.route;
      throw new RouteNotFoundError('A route of the requested distance could not be found from this location. Try another location.');
    }

    if (!publicStart || publicStart.distance > MAX_START_SNAP_METERS) {
      throw new RouteNotFoundError('No walkable road found near the starting location. Try another location.');
    }
    let route: RouteCandidate | null;
    if (publicStart.fraction < 1e-9) {
      route = generateRoute(this.graph, publicStart.from, [], targetDistanceMeters, this.random);
    } else if (publicStart.fraction > 1 - 1e-9) {
      route = generateRoute(this.graph, publicStart.to, [], targetDistanceMeters, this.random);
    } else {
      let nodeId = -1;
      while (this.graph.nodes.has(nodeId)) nodeId--;
      route = withSplitRouteGraphAtPoint(
        this.graph,
        publicStart.from,
        publicStart.to,
        nodeId,
        publicStart.point,
        () => generateRoute(this.graph, nodeId, [], targetDistanceMeters, this.random)
      );
    }
    if (!route) throw new RouteNotFoundError('A route of the requested distance could not be found from this location. Try another location.');
    return route.route;
  }
}

function generateRoute(
  graph: RouteGraph,
  start: number,
  connector: RouteCoordinate[],
  targetDistanceMeters: number,
  random: () => number
): RouteCandidate | null {
  const accessDistance = connector.slice(1).reduce(
    (sum, point, index) => sum + haversineMeters(connector[index], point),
    0
  );
  const half = targetDistanceMeters / 2 - accessDistance;
  const minDistance = targetDistanceMeters * (1 - DISTANCE_TOLERANCE);
  const maxDistance = targetDistanceMeters * (1 + DISTANCE_TOLERANCE);
  const maxOutbound = (maxDistance - 2 * accessDistance) / 2;
  if (half <= 0 || maxOutbound <= 0) return null;

  const outbound = shortestPaths(graph, start, undefined, maxOutbound);
  const candidates: Array<{
    path: number[];
    distance: number;
    split?: { from: number; to: number; id: number; point: RouteCoordinate };
  }> = [];
  for (const [id, distance] of outbound.distances) {
    if (id !== start && distance <= maxOutbound) {
      candidates.push({ path: pathTo(outbound, id), distance });
    }
  }

  let virtualId = -1;
  while (graph.nodes.has(virtualId)) virtualId--;
  for (const [from, edges] of graph.edges) {
    const fromDistance = outbound.distances.get(from);
    if (fromDistance === undefined || fromDistance >= half) continue;
    for (const edge of edges) {
      if (edge.length <= 0 || fromDistance + edge.length <= half) continue;
      const fraction = (half - fromDistance) / edge.length;
      if (fraction <= 0 || fraction >= 1) continue;
      const startPoint = graph.nodes.get(from)!;
      const endPoint = graph.nodes.get(edge.to)!;
      // Take the short longitude path so segments crossing ±180° stay near the antimeridian.
      const longitudeDelta = ((endPoint.lon - startPoint.lon + 540) % 360) - 180;
      const point = {
        lat: startPoint.lat + (endPoint.lat - startPoint.lat) * fraction,
        lon: ((startPoint.lon + longitudeDelta * fraction + 540) % 360) - 180,
      };
      candidates.push({
        path: [...pathTo(outbound, from), virtualId],
        distance: fromDistance + haversineMeters(startPoint, point),
        split: { from, to: edge.to, id: virtualId, point },
      });
    }
  }

  const inBand = candidates.filter(
    (candidate) => Math.abs(candidate.distance - half) <= Math.max(1, half * DISTANCE_TOLERANCE)
  );
  const ordered = [...inBand];
  const inBandSet = new Set(inBand);
  for (let i = ordered.length - 1; i > 0; i--) {
    const index = Math.min(i, Math.floor(random() * (i + 1)));
    [ordered[i], ordered[index]] = [ordered[index], ordered[i]];
  }
  ordered.push(
    ...candidates
      .filter((candidate) => !inBandSet.has(candidate))
      .sort((a, b) => Math.abs(a.distance - half) - Math.abs(b.distance - half))
  );

  let best: RouteCandidate | null = null;
  let validCandidates = 0;
  for (const candidate of ordered) {
    const tryCandidate = (): RouteCandidate | null => {
      const remaining = maxDistance - 2 * accessDistance - candidate.distance;
      if (remaining < 0) return null;
      const outboundEdges = new Set<string>();
      for (let i = 1; i < candidate.path.length; i++) {
        outboundEdges.add(`${candidate.path[i - 1]}-${candidate.path[i]}`);
        outboundEdges.add(`${candidate.path[i]}-${candidate.path[i - 1]}`);
      }
      const weightedReturn = shortestPaths(
        graph,
        candidate.path.at(-1)!,
        (edge) =>
          outboundEdges.has(`${edge.from}-${edge.to}`)
            ? edge.length * REUSE_PENALTY
            : edge.length,
        remaining * REUSE_PENALTY,
        start
      );
      let returnPath = weightedReturn.distances.has(start) ? pathTo(weightedReturn, start) : null;
      if (returnPath && pathLength(graph, returnPath) > remaining) returnPath = null;
      if (!returnPath) {
        const shortestReturn = shortestPaths(
          graph,
          candidate.path.at(-1)!,
          undefined,
          remaining,
          start
        );
        if (shortestReturn.distances.has(start)) returnPath = pathTo(shortestReturn, start);
      }
      if (!returnPath) return null;

      const fullPath = [...candidate.path, ...returnPath.slice(1)];
      const distance = pathLength(graph, fullPath) + 2 * accessDistance;
      if (distance < minDistance || distance > maxDistance) return null;

      const visited = new Set<string>();
      let repeatedDistance = accessDistance;
      for (let i = 1; i < fullPath.length; i++) {
        const from = fullPath[i - 1];
        const to = fullPath[i];
        const key = from < to ? `${from},${to}` : `${to},${from}`;
        if (visited.has(key)) {
          repeatedDistance += haversineMeters(graph.nodes.get(from)!, graph.nodes.get(to)!);
        }
        visited.add(key);
      }
      return {
        score: repeatedDistance + Math.abs(distance - targetDistanceMeters),
        route: {
          distanceMeters: Math.round(distance),
          targetDistanceMeters,
          waypoints: connector.length > 0
            ? [
                ...connector.slice(0, -1),
                ...fullPath.map((id) => graph.nodes.get(id)!),
                ...connector.slice(0, -1).reverse(),
              ]
            : fullPath.map((id) => graph.nodes.get(id)!),
        },
      };
    };
    const route = candidate.split
      ? withSplitRouteGraphAtPoint(
          graph, candidate.split.from, candidate.split.to, candidate.split.id,
          candidate.split.point, tryCandidate
        )
      : tryCandidate();
    if (route) {
      if (!best || route.score < best.score) best = route;
      // shortcut: sample valid candidates to bound routing work; expand if route quality needs it.
      if (++validCandidates >= MAX_VALID_CANDIDATES) break;
    }
  }
  return best;
}

function buildUsableGraph(snapshot: OsmNetworkSnapshot): RouteGraph {
  const graph = buildRouteGraph(snapshot);
  for (const edges of graph.edges.values()) {
    if (edges.some((edge) => edge.length > 0)) return graph;
  }
  throw new RouteNetworkNotAvailableError('OSM network has no runnable edges');
}
