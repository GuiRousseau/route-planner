import { describe, expect, it } from 'bun:test';
import { OsmRouteGenerator } from './osm-route-generator.ts';
import {
  RouteNetworkNotAvailableError,
  RouteNotFoundError,
} from '../../application/ports/inbound/route-generator.ts';
import { gridSnapshot } from '../../application/use-cases/grid-snapshot.fixture.ts';
import type { OsmNetworkSnapshot } from '../../domain/osm/osm-network.ts';

const repositoryOf = (snapshot: OsmNetworkSnapshot | null) => ({
  save: async () => {},
  load: async () => snapshot && { ...snapshot, nodeTags: snapshot.nodeTags ?? {} },
});
const start = { lat: 46.8, lon: -71.2 };

describe('OsmRouteGenerator', () => {
  it('allows only the starting private road as an access path and returns to the start', async () => {
    const snapshot: OsmNetworkSnapshot = {
      sourceTimestamp: '', importedAt: '',
      bounds: { south: -1, west: -1, north: 1, east: 1 },
      ways: [
        { id: 1, nodes: [1, 2], geometry: [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.001 }], tags: { highway: 'residential', access: 'private' } },
        { id: 2, nodes: [2, 3], geometry: [{ lat: 0, lon: 0.001 }, { lat: 0, lon: 0.023 }], tags: { highway: 'residential' } },
        { id: 3, nodes: [3, 4], geometry: [{ lat: 0, lon: 0.023 }, { lat: 0, lon: 0.04 }], tags: { highway: 'residential', access: 'private' } },
      ],
    };
    const generator = await OsmRouteGenerator.create(repositoryOf(snapshot), () => 0);
    const startPoint = { lat: 0, lon: 0.0005 };
    const route = await generator.execute(startPoint);
    expect(route.waypoints[0].lat).toBeCloseTo(startPoint.lat, 8);
    expect(route.waypoints[0].lon).toBeCloseTo(startPoint.lon, 8);
    expect(route.waypoints.at(-1)).toEqual(route.waypoints[0]);
    expect(route.waypoints).not.toContainEqual({ lat: 0, lon: 0.04 });
    expect(route.distanceMeters).toBeGreaterThanOrEqual(4500);
    expect(route.distanceMeters).toBeLessThanOrEqual(5500);

    const justInside = await generator.execute({ lat: 0.000089, lon: 0.0005 });
    expect(justInside.waypoints[0].lon).toBeCloseTo(0.0005, 6);
    const justOutside = await generator.execute({ lat: 0.000091, lon: 0.0005 });
    expect(justOutside.waypoints[0]).toEqual({ lat: 0, lon: 0.001 });
  });

  it('does not open a private road when the start is more than 10 metres away', async () => {
    const snapshot = loopSnapshot([]);
    snapshot.ways[1] = {
      id: 2, nodes: [1, 4],
      geometry: [{ lat: 0, lon: 0 }, { lat: 0.02, lon: 0 }],
      tags: { highway: 'residential', access: 'private' },
    };
    const generator = await OsmRouteGenerator.create(repositoryOf(snapshot), () => 0);
    const route = await generator.execute({ lat: 0, lon: 0.0225 });
    expect(route.waypoints).not.toContainEqual({ lat: 0.02, lon: 0 });
  });

  it('prefers a coincident public road over a nearby disconnected private road', async () => {
    const snapshot = loopSnapshot([]);
    snapshot.ways.push({
      id: 3,
      nodes: [5, 6],
      geometry: [{ lat: 0.00005, lon: 0 }, { lat: 0.00005, lon: 0.0225 }],
      tags: { highway: 'residential', access: 'private' },
    });
    const generator = await OsmRouteGenerator.create(repositoryOf(snapshot), () => 0);
    const route = await generator.execute({ lat: 0, lon: 0 });

    expect(route.waypoints[0]).toEqual({ lat: 0, lon: 0 });
    expect(route.waypoints).not.toContainEqual({ lat: 0.00005, lon: 0 });
  });

  it('does not permit roads marked foot=no even when starting on them', async () => {
    const snapshot = loopSnapshot([]);
    snapshot.ways[1] = {
      id: 2, nodes: [1, 4],
      geometry: [{ lat: 0, lon: 0 }, { lat: 0.02, lon: 0 }],
      tags: { highway: 'residential', access: 'private', foot: 'no' },
    };
    const generator = await OsmRouteGenerator.create(repositoryOf(snapshot), () => 0);
    await expect(generator.execute({ lat: 0.01, lon: 0 })).rejects.toBeInstanceOf(RouteNotFoundError);
  });

  it('rejects a private start road without a public connection', async () => {
    const snapshot = loopSnapshot([]);
    snapshot.ways[1] = {
      id: 2, nodes: [4, 5],
      geometry: [{ lat: 0.01, lon: 0 }, { lat: 0.02, lon: 0 }],
      tags: { highway: 'residential', access: 'private' },
    };
    const generator = await OsmRouteGenerator.create(repositoryOf(snapshot), () => 0);
    await expect(generator.execute({ lat: 0.015, lon: 0 })).rejects.toThrow('The private road at the starting location is not connected to a walkable road');
  });

  it('builds a round trip of about 5 km that starts and ends at the same node', async () => {
    const generator = await OsmRouteGenerator.create(repositoryOf(gridSnapshot()), () => 0.5);
    const route = await generator.execute(start);

    expect(route.distanceMeters).toBeGreaterThanOrEqual(4500);
    expect(route.distanceMeters).toBeLessThanOrEqual(5500);
    expect(route.waypoints[0]).toEqual(route.waypoints.at(-1));
    expect(route.waypoints.length).toBeGreaterThan(10);
  });

  it('snaps a public start to its road segment when stored nodes are far away', async () => {
    const snapshot: OsmNetworkSnapshot = {
      sourceTimestamp: '',
      importedAt: '',
      bounds: { south: -1, west: -1, north: 1, east: 1 },
      ways: [{
        id: 1,
        nodes: [1, 2],
        geometry: [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.045 }],
        tags: { highway: 'residential' },
      }],
    };
    const generator = await OsmRouteGenerator.create(repositoryOf(snapshot), () => 0);
    const route = await generator.execute({ lat: 0.001, lon: 0.0225 });
    const snappedPoint = { lat: 0, lon: 0.0225 };

    expect(route.waypoints[0].lat).toBeCloseTo(snappedPoint.lat, 8);
    expect(route.waypoints[0].lon).toBeCloseTo(snappedPoint.lon, 8);
    expect(route.waypoints.at(-1)?.lat).toBeCloseTo(snappedPoint.lat, 8);
    expect(route.waypoints.at(-1)?.lon).toBeCloseTo(snappedPoint.lon, 8);
    expect(route.distanceMeters).toBeGreaterThanOrEqual(4500);
    expect(route.distanceMeters).toBeLessThanOrEqual(5500);
    expect(await generator.execute({ lat: 0.001, lon: 0.0225 })).toEqual(route);
  });

  it('places a turnaround inside a long OSM segment when no stored node is close enough', async () => {
    const snapshot: OsmNetworkSnapshot = {
      sourceTimestamp: '',
      importedAt: '',
      bounds: { south: -1, west: -1, north: 1, east: 1 },
      ways: [{
        id: 1,
        nodes: [1, 2],
        geometry: [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.0315 }],
        tags: { highway: 'residential' },
      }],
    };
    const generator = await OsmRouteGenerator.create(repositoryOf(snapshot));
    const route = await generator.execute({ lat: 0, lon: 0 });

    expect(route.waypoints[0]).toEqual({ lat: 0, lon: 0 });
    expect(route.waypoints.at(-1)).toEqual({ lat: 0, lon: 0 });
    expect(route.waypoints[1].lon).toBeGreaterThan(0);
    expect(route.waypoints[1].lon).toBeLessThan(0.0315);
    expect(route.distanceMeters).toBeGreaterThanOrEqual(4500);
    expect(route.distanceMeters).toBeLessThanOrEqual(5500);
  });

  it('interpolates turnarounds across the antimeridian', async () => {
    const startPoint = { lat: 0, lon: 179.98 };
    const snapshot: OsmNetworkSnapshot = {
      sourceTimestamp: '',
      importedAt: '',
      bounds: { south: -1, west: -180, north: 1, east: 180 },
      ways: [{
        id: 1,
        nodes: [1, 2],
        geometry: [startPoint, { lat: 0, lon: -179.98 }],
        tags: { highway: 'residential' },
      }],
    };
    const generator = await OsmRouteGenerator.create(repositoryOf(snapshot));
    const route = await generator.execute(startPoint);

    expect(route.waypoints[0]).toEqual(startPoint);
    expect(route.waypoints.at(-1)).toEqual(startPoint);
    expect(Math.abs(route.waypoints[1].lon)).toBeGreaterThan(179.9);
    expect(route.distanceMeters).toBeGreaterThanOrEqual(4500);
    expect(route.distanceMeters).toBeLessThanOrEqual(5500);
  });

  it('does not reverse a pedestrian one-way outbound path for the return', async () => {
    const snapshot: OsmNetworkSnapshot = {
      sourceTimestamp: '',
      importedAt: '',
      bounds: { south: -1, west: -1, north: 1, east: 1 },
      ways: [{
        id: 1,
        nodes: [1, 2],
        geometry: [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.045 }],
        tags: { highway: 'residential', 'oneway:foot': 'yes' },
      }],
    };
    const generator = await OsmRouteGenerator.create(repositoryOf(snapshot));

    await expect(generator.execute({ lat: 0, lon: 0 })).rejects.toBeInstanceOf(RouteNotFoundError);
  });

  it('avoids retracing the outbound path when an alternative exists', async () => {
    const generator = await OsmRouteGenerator.create(repositoryOf(gridSnapshot()), () => 0.5);
    const route = await generator.execute(start);
    const keys = route.waypoints.map((p) => `${p.lat},${p.lon}`);
    const unique = new Set(keys);

    expect(unique.size).toBeGreaterThan(keys.length * 0.6);
    expect(route.distanceMeters).toBeGreaterThanOrEqual(4500);
    expect(route.distanceMeters).toBeLessThanOrEqual(5500);
  });

  it('prefers a loop over an earlier acceptable out-and-back', async () => {
    const origin = { lat: 0, lon: 0 };
    const deadEnd = { lat: 0, lon: -0.0225 };
    const corners = [
      origin,
      { lat: 0.01125, lon: 0 },
      { lat: 0.01125, lon: 0.01125 },
      { lat: 0, lon: 0.01125 },
      origin,
    ];
    const snapshot: OsmNetworkSnapshot = {
      sourceTimestamp: '', importedAt: '',
      bounds: { south: -1, west: -1, north: 1, east: 1 },
      ways: [
        { id: 1, nodes: [1, 2], geometry: [origin, deadEnd], tags: { highway: 'residential' } },
        { id: 2, nodes: [1, 3, 4, 5, 1], geometry: corners, tags: { highway: 'residential' } },
      ],
    };
    const generator = await OsmRouteGenerator.create(repositoryOf(snapshot), () => 0);
    const route = await generator.execute(origin);

    expect(route.waypoints).not.toContainEqual(deadEnd);
    expect(route.waypoints).toHaveLength(5);
    expect(route.waypoints[0]).toEqual(route.waypoints.at(-1));
    expect(route.distanceMeters).toBeGreaterThanOrEqual(4500);
    expect(route.distanceMeters).toBeLessThanOrEqual(5500);
  });

  it('can select different routes for the same start', async () => {
    const first = await OsmRouteGenerator.create(repositoryOf(gridSnapshot()), () => 0);
    const second = await OsmRouteGenerator.create(repositoryOf(gridSnapshot()), () => 0.7);
    const firstRoute = await first.execute(start);
    const secondRoute = await second.execute(start);

    expect(firstRoute.waypoints).not.toEqual(secondRoute.waypoints);
    for (const route of [firstRoute, secondRoute]) {
      expect(route.waypoints[0]).toEqual(route.waypoints.at(-1));
      expect(route.distanceMeters).toBeGreaterThanOrEqual(4500);
      expect(route.distanceMeters).toBeLessThanOrEqual(5500);
    }
  });

  it('retraces the outbound path when the preferred alternative exceeds the distance limit', async () => {
    const snapshot = loopSnapshot([
      { lat: 0.04, lon: 0 },
      { lat: 0.04, lon: 0.0225 },
    ]);
    const generator = await OsmRouteGenerator.create(repositoryOf(snapshot), () => 0);
    const route = await generator.execute({ lat: 0, lon: 0 });

    expect(route.waypoints).toHaveLength(3);
    expect(route.waypoints[0]).toEqual({ lat: 0, lon: 0 });
    expect(route.waypoints[2]).toEqual(route.waypoints[0]);
    expect(route.distanceMeters).toBeGreaterThanOrEqual(4500);
    expect(route.distanceMeters).toBeLessThanOrEqual(5500);
  });

  it('prefers an alternative return path when it stays within the distance limit', async () => {
    const via = { lat: 0.004, lon: 0.01125 };
    const generator = await OsmRouteGenerator.create(repositoryOf(loopSnapshot([via])), () => 0);
    const route = await generator.execute({ lat: 0, lon: 0 });

    expect(route.waypoints[0]).toEqual({ lat: 0, lon: 0 });
    expect(route.waypoints).toContainEqual({ lat: 0, lon: 0.0225 });
    expect(route.waypoints).toContainEqual(via);
    expect(route.waypoints.at(-1)).toEqual(route.waypoints[0]);
    expect(route.distanceMeters).toBeGreaterThanOrEqual(4500);
    expect(route.distanceMeters).toBeLessThanOrEqual(5500);
  });

  it('reports when no turnaround can produce the target distance', async () => {
    const generator = await OsmRouteGenerator.create(repositoryOf(gridSnapshot(5)));
    await expect(generator.execute(start)).rejects.toBeInstanceOf(RouteNotFoundError);
  });

  it('tries another reachable turnaround when the closest candidate has no return path', async () => {
    const startPoint = { lat: 0, lon: 0 };
    const snapshot: OsmNetworkSnapshot = {
      sourceTimestamp: '',
      importedAt: '',
      bounds: { south: -1, west: -1, north: 1, east: 1 },
      ways: [
        {
          id: 1,
          nodes: [1, 2],
          geometry: [startPoint, { lat: 0, lon: 0.0216 }],
          tags: { highway: 'residential', 'oneway:foot': 'yes' },
        },
        {
          id: 2,
          nodes: [1, 3],
          geometry: [startPoint, { lat: 0, lon: 0.0207 }],
          tags: { highway: 'residential' },
        },
      ],
    };
    const generator = await OsmRouteGenerator.create(repositoryOf(snapshot), () => 0);
    const route = await generator.execute(startPoint);

    expect(route.distanceMeters).toBeGreaterThanOrEqual(4500);
    expect(route.distanceMeters).toBeLessThanOrEqual(5500);
    expect(route.waypoints).toContainEqual({ lat: 0, lon: 0.0207 });
  });

  it('includes a long private connector in the outbound distance budget', async () => {
    const snapshot: OsmNetworkSnapshot = {
      sourceTimestamp: '',
      importedAt: '',
      bounds: { south: -1, west: -1, north: 1, east: 1 },
      ways: [
        {
          id: 1,
          nodes: [1, 2],
          geometry: [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.018 }],
          tags: { highway: 'residential', access: 'private' },
        },
        {
          id: 2,
          nodes: [2, 3],
          geometry: [{ lat: 0, lon: 0.018 }, { lat: 0, lon: 0.02385 }],
          tags: { highway: 'residential' },
        },
      ],
    };
    const generator = await OsmRouteGenerator.create(repositoryOf(snapshot));
    const route = await generator.execute({ lat: 0, lon: 0 }, 5300);

    expect(route.distanceMeters).toBeGreaterThanOrEqual(4770);
    expect(route.distanceMeters).toBeLessThanOrEqual(5830);
  });

  it('tries alternate private exits when the nearest exit cannot make a route', async () => {
    const privateStart = { lat: 0, lon: 0.001 };
    const snapshot: OsmNetworkSnapshot = {
      sourceTimestamp: '',
      importedAt: '',
      bounds: { south: -1, west: -1, north: 1, east: 1 },
      ways: [
        {
          id: 1,
          nodes: [1, 2, 3],
          geometry: [{ lat: 0, lon: 0 }, privateStart, { lat: 0, lon: 0.002 }],
          tags: { highway: 'residential', access: 'private' },
        },
        {
          id: 2,
          nodes: [1, 4],
          geometry: [{ lat: 0, lon: 0 }, { lat: 0, lon: -0.001 }],
          tags: { highway: 'residential' },
        },
        {
          id: 3,
          nodes: [3, 5],
          geometry: [{ lat: 0, lon: 0.002 }, { lat: 0, lon: 0.0245 }],
          tags: { highway: 'residential' },
        },
      ],
    };
    const generator = await OsmRouteGenerator.create(repositoryOf(snapshot), () => 0);
    const route = await generator.execute(privateStart);

    expect(route.distanceMeters).toBeGreaterThanOrEqual(4500);
    expect(route.distanceMeters).toBeLessThanOrEqual(5500);
    expect(route.waypoints[0].lat).toBeCloseTo(privateStart.lat, 8);
    expect(route.waypoints[0].lon).toBeCloseTo(privateStart.lon, 8);
    expect(route.waypoints).toContainEqual({ lat: 0, lon: 0.002 });
  });

  it('ignores ways that are not runnable', async () => {
    const snapshot = gridSnapshot(5);
    snapshot.ways.forEach((way) => (way.tags = { highway: 'motorway' }));

    await expect(OsmRouteGenerator.create(repositoryOf(snapshot))).rejects.toBeInstanceOf(
      RouteNetworkNotAvailableError
    );
  });

  function loopSnapshot(via: Array<{ lat: number; lon: number }>): OsmNetworkSnapshot {
    const start = { lat: 0, lon: 0 };
    const turnaround = { lat: 0, lon: 0.0225 };
    return {
      sourceTimestamp: '2026-10-30T12:00:00Z',
      importedAt: '2026-10-31T12:00:00Z',
      bounds: { south: -1, west: -1, north: 1, east: 1 },
      ways: [
        { id: 1, nodes: [1, 2], geometry: [start, turnaround], tags: { highway: 'residential' } },
        {
          id: 2,
          nodes: [1, ...via.map((_, index) => index + 3), 2],
          geometry: [start, ...via, turnaround],
          tags: { highway: 'residential' },
        },
      ],
    };
  }

  it('fails when the start point is far from any way', async () => {
    const generator = await OsmRouteGenerator.create(repositoryOf(gridSnapshot()));
    await expect(generator.execute({ lat: 10, lon: 10 })).rejects.toThrow(
      'No walkable road found near the starting location'
    );
  });

  it('fails when no OSM network was imported', async () => {
    await expect(OsmRouteGenerator.create(repositoryOf(null))).rejects.toBeInstanceOf(
      RouteNetworkNotAvailableError
    );
  });

  it('rejects legacy snapshots without node access data', async () => {
    const snapshot = gridSnapshot();
    delete snapshot.nodeTags;
    await expect(OsmRouteGenerator.create({ save: async () => {}, load: async () => snapshot }))
      .rejects.toThrow('OSM network lacks node access data');
  });

  it('loads the network only during initialization and reuses the graph', async () => {
    let loads = 0;
    const generator = await OsmRouteGenerator.create({
      save: async () => {},
      load: async () => {
        loads++;
        if (loads > 1) throw new Error('Unexpected reload');
        return gridSnapshot();
      },
    }, () => 0.5);
    const first = await generator.execute(start);
    const second = await generator.execute(start);
    expect(first.distanceMeters).toBeGreaterThan(4000);
    expect(second).toEqual(first);
    expect(loads).toBe(1);
  });
});
