import { describe, expect, it } from 'bun:test';
import type { OsmCoordinate, OsmHighwayWay } from '../../domain/osm/osm-network.ts';
import { privateStartConnector } from './osm-private-start.ts';
import type { RouteGraph } from './osm-route-graph.ts';

const publicGraph: RouteGraph = {
  nodes: new Map([
    [1, { lat: 0, lon: 0 }],
    [3, { lat: 0, lon: 0.011 }],
    [4, { lat: 0.00006, lon: 0 }],
  ]),
  edges: new Map([
    [1, [{ from: 1, to: 3, length: 1 }]],
    [3, [{ from: 3, to: 1, length: 1 }]],
    [4, [{ from: 4, to: 1, length: 1 }]],
  ]),
};

function privateWay(id: number, nodes: number[], geometry: OsmCoordinate[]): OsmHighwayWay {
  return { id, nodes, geometry, tags: { highway: 'residential', access: 'private' } };
}

describe('privateStartConnector', () => {
  it('chooses the nearer public exit from a private road with two exits', () => {
    const way = privateWay(1, [1, 2, 3], [
      { lat: 0, lon: 0 },
      { lat: 0, lon: 0.01 },
      { lat: 0, lon: 0.011 },
    ]);

    const result = privateStartConnector([way], undefined, publicGraph, { lat: 0, lon: 0.009 });

    expect(result?.paths.map((path) => path.node)).toEqual([3, 1]);
    expect(result?.paths[0].path.at(-1)).toEqual({ lat: 0, lon: 0.011 });
    expect(result?.paths[0].path[0].lon).toBeCloseTo(0.009, 7);
    expect(result?.distance).toBeCloseTo(0, 7);
  });

  it('chooses the nearest private road rather than the first one in the snapshot', () => {
    const farther = privateWay(1, [4, 5], [
      { lat: 0.00006, lon: 0 },
      { lat: 0.00006, lon: 0.01 },
    ]);
    const nearer = privateWay(2, [1, 2], [
      { lat: 0, lon: 0 },
      { lat: 0, lon: 0.01 },
    ]);

    const result = privateStartConnector([farther, nearer], undefined, publicGraph, { lat: 0.00001, lon: 0.005 });

    expect(result?.paths[0].node).toBe(1);
    expect(result?.paths[0].path[0].lat).toBeCloseTo(0, 7);
  });

  it('matches a segment crossing the antimeridian without matching a distant point', () => {
    const way = privateWay(1, [10, 11], [
      { lat: 0, lon: 179.999 },
      { lat: 0, lon: -179.999 },
    ]);
    const graph: RouteGraph = {
      nodes: new Map([[10, way.geometry[0]]]),
      edges: new Map([[10, [{ from: 10, to: 12, length: 1 }]]]),
    };

    const result = privateStartConnector([way], undefined, graph, { lat: 0, lon: 180 });

    expect(result?.paths[0].node).toBe(10);
    expect(result?.paths[0].path[0].lon).toBeCloseTo(-180, 7);
    expect(privateStartConnector([way], undefined, graph, { lat: 0, lon: 0 })).toBeNull();
  });

  it('does not open no-access or otherwise excluded roads', () => {
    const geometry = [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.01 }];
    const restrictedTags: Array<Record<string, string>> = [
      { highway: 'residential', access: 'no' },
      { highway: 'residential', access: 'private', foot: 'no' },
      { highway: 'motorway', access: 'private' },
    ];
    for (const tags of restrictedTags) {
      expect(privateStartConnector([{ id: 1, nodes: [1, 2], geometry, tags }], undefined, publicGraph, { lat: 0, lon: 0.005 })).toBeNull();
    }
  });

  it('does not use a private connector that forbids pedestrian direction reversal', () => {
    const way = privateWay(1, [1, 2], [
      { lat: 0, lon: 0 },
      { lat: 0, lon: 0.01 },
    ]);
    way.tags['oneway:foot'] = 'yes';

    expect(privateStartConnector([way], undefined, publicGraph, { lat: 0, lon: 0.005 })).toBeNull();
  });
});
