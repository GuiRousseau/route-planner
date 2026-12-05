import { describe, expect, it } from 'bun:test';
import { isRunnableWay, pathTo, shortestPaths, type RouteGraph } from './osm-route-graph.ts';

describe('OSM route graph', () => {
  it('respects pedestrian access overrides while rejecting prohibited ways', () => {
    expect(isRunnableWay({ highway: 'residential', access: 'private' })).toBe(false);
    expect(isRunnableWay({ highway: 'residential', access: 'private', foot: 'yes' })).toBe(true);
    expect(isRunnableWay({ highway: 'residential', foot: 'private' })).toBe(false);
    expect(isRunnableWay({ highway: 'residential', foot: 'no' })).toBe(false);
    expect(isRunnableWay({ highway: 'motorway', foot: 'yes' })).toBe(false);
    expect(isRunnableWay({ highway: 'path' })).toBe(true);
  });

  it('finds the shortest connected path and respects the distance limit', () => {
    const graph: RouteGraph = {
      nodes: new Map(),
      edges: new Map([
        [1, [{ from: 1, to: 2, length: 10 }, { from: 1, to: 3, length: 1 }]],
        [3, [{ from: 3, to: 2, length: 2 }]],
        [2, [{ from: 2, to: 4, length: 3 }]],
      ]),
    };

    const paths = shortestPaths(graph, 1, undefined, 4);

    expect(paths.distances.get(2)).toBe(3);
    expect(pathTo(paths, 2)).toEqual([1, 3, 2]);
    expect(paths.distances.has(4)).toBe(false);
    expect(paths.distances.has(5)).toBe(false);
  });
});
