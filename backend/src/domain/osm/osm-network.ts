export interface OsmBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface OsmCoordinate {
  lat: number;
  lon: number;
}

export interface OsmHighwayWay {
  id: number;
  nodes: number[];
  geometry: OsmCoordinate[];
  tags: Record<string, string>;
}

export interface OsmNetworkSnapshot {
  sourceTimestamp: string;
  importedAt: string;
  bounds: OsmBounds;
  ways: OsmHighwayWay[];
  nodeTags?: Record<number, Record<string, string>>;
}

export function isOsmNetworkSnapshot(value: unknown): value is OsmNetworkSnapshot {
  if (typeof value !== 'object' || value === null) return false;

  const snapshot = value as Record<string, unknown>;
  return (
    typeof snapshot.sourceTimestamp === 'string' &&
    typeof snapshot.importedAt === 'string' &&
    isOsmBounds(snapshot.bounds) &&
    Array.isArray(snapshot.ways) &&
    snapshot.ways.every(isOsmHighwayWay) &&
    (snapshot.nodeTags === undefined || isOsmNodeTags(snapshot.nodeTags))
  );
}

function isOsmNodeTags(value: unknown): value is Record<number, Record<string, string>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.values(value).every(
    (tags) =>
      typeof tags === 'object' &&
      tags !== null &&
      !Array.isArray(tags) &&
      Object.values(tags).every((tag) => typeof tag === 'string')
  );
}

export function isOsmBounds(value: unknown): value is OsmBounds {
  if (typeof value !== 'object' || value === null) return false;

  const bounds = value as Record<string, unknown>;
  return (
    isFiniteNumber(bounds.south) &&
    isFiniteNumber(bounds.west) &&
    isFiniteNumber(bounds.north) &&
    isFiniteNumber(bounds.east)
  );
}

function isOsmHighwayWay(value: unknown): value is OsmHighwayWay {
  if (typeof value !== 'object' || value === null) return false;

  const way = value as Record<string, unknown>;
  return (
    isFiniteNumber(way.id) &&
    Array.isArray(way.nodes) &&
    way.nodes.every(isFiniteNumber) &&
    Array.isArray(way.geometry) &&
    way.geometry.every(isOsmCoordinate) &&
    typeof way.tags === 'object' &&
    way.tags !== null &&
    !Array.isArray(way.tags) &&
    Object.values(way.tags).every((tag) => typeof tag === 'string')
  );
}

function isOsmCoordinate(value: unknown): value is OsmCoordinate {
  if (typeof value !== 'object' || value === null) return false;

  const coordinate = value as Record<string, unknown>;
  return isFiniteNumber(coordinate.lat) && isFiniteNumber(coordinate.lon);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
