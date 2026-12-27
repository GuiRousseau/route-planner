import { describe, expect, it } from 'bun:test';
import {
  buildRouteGraph,
  isRunnableNode,
  isRunnableWay,
  oneWayFootDirection,
  pathTo,
  shortestPaths,
  withSplitRouteGraphAtPoint,
  type RouteGraph,
} from './osm-route-graph.ts';

describe('OSM route graph', () => {
  it('respects pedestrian access overrides while rejecting prohibited ways', () => {
    expect(isRunnableWay({ highway: 'residential', access: 'private' })).toBe(false);
    expect(isRunnableWay({ highway: 'residential', access: 'private', foot: 'yes' })).toBe(true);
    expect(isRunnableWay({ highway: 'residential', foot: 'private' })).toBe(false);
    expect(isRunnableWay({ highway: 'residential', foot: 'no' })).toBe(false);
    expect(isRunnableWay({ highway: 'residential', foot: 'customers' })).toBe(false);
    expect(isRunnableWay({ highway: 'residential', access: 'permit' })).toBe(false);
    expect(isRunnableWay({ highway: 'residential', foot: 'use_sidepath' })).toBe(false);
    expect(isRunnableWay({ highway: 'motorway', foot: 'yes' })).toBe(false);
    expect(isRunnableWay({ highway: 'path' })).toBe(true);
  });

  it('honors pedestrian-only one-way direction and leaves vehicle one-way tags alone', () => {
    expect(oneWayFootDirection({ oneway: 'yes' })).toBe(0);
    expect(oneWayFootDirection({ 'oneway:foot': 'yes' })).toBe(1);
    expect(oneWayFootDirection({ 'oneway:foot': '-1' })).toBe(-1);
    const snapshot = {
      sourceTimestamp: '',
      importedAt: '',
      bounds: { south: -1, west: -1, north: 1, east: 1 },
      ways: [{
        id: 1,
        nodes: [1, 2],
        geometry: [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.01 }],
        tags: { highway: 'residential', 'oneway:foot': 'yes' },
      }],
    };
    const graph = buildRouteGraph(snapshot);

    expect(shortestPaths(graph, 1).distances.has(2)).toBe(true);
    expect(shortestPaths(graph, 2).distances.has(1)).toBe(false);
  });

  it('blocks restricted barrier nodes unless pedestrian access is explicitly allowed', () => {
    expect(isRunnableNode({ barrier: 'gate', foot: 'no' })).toBe(false);
    expect(isRunnableNode({ barrier: 'wall' })).toBe(false);
    expect(isRunnableNode({ barrier: 'gate', foot: 'yes' })).toBe(true);

    const snapshot = {
      sourceTimestamp: '',
      importedAt: '',
      bounds: { south: -1, west: -1, north: 1, east: 1 },
      ways: [{
        id: 1,
        nodes: [1, 2, 3],
        geometry: [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.01 }, { lat: 0, lon: 0.02 }],
        tags: { highway: 'residential' },
      }],
      nodeTags: { 2: { barrier: 'gate', foot: 'no' } },
    };

    expect(shortestPaths(buildRouteGraph(snapshot), 1).distances.has(3)).toBe(false);
    snapshot.nodeTags[2] = { barrier: 'gate', foot: 'yes' };
    expect(shortestPaths(buildRouteGraph(snapshot), 1).distances.has(3)).toBe(true);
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

  it('temporarily splits a road and restores it, even when routing fails', () => {
    const graph = buildRouteGraph({
      sourceTimestamp: '', importedAt: '', bounds: { south: -1, west: -1, north: 1, east: 1 },
      ways: [{
        id: 1, nodes: [1, 2], geometry: [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.02 }],
        tags: { highway: 'residential' },
      }],
    });
    const originalEdges = [...graph.edges].map(([id, edges]) => [id, [...edges]]);
    expect(() => withSplitRouteGraphAtPoint(graph, 1, 2, -1, { lat: 0, lon: 0.01 }, () => {
      expect(pathTo(shortestPaths(graph, 1), 2)).toEqual([1, -1, 2]);
      expect(pathTo(shortestPaths(graph, 2), 1)).toEqual([2, -1, 1]);
      throw new Error('test failure');
    })).toThrow('test failure');
    expect(graph.nodes.has(-1)).toBe(false);
    expect([...graph.edges]).toEqual(originalEdges);
  });
});
