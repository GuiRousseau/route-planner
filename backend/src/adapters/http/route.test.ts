import { describe, expect, it, mock } from 'bun:test';
import express from 'express';
import type { AddressInfo } from 'node:net';
import {
  RouteNetworkNotAvailableError,
  RouteNotFoundError,
  type RouteCoordinate,
  type RouteGenerator,
} from '../../application/ports/inbound/route-generator.ts';
import { createRouteRouter } from './route.ts';

describe('route endpoint', () => {
  it('accepts a route generator independent of the map data implementation', async () => {
    const startPoint = { lat: 46.8, lon: -71.2 };
    const route = { distanceMeters: 5000, targetDistanceMeters: 5000, waypoints: [startPoint] };
    let receivedStart: RouteCoordinate | undefined;
    const generator: RouteGenerator = {
      execute: async (start) => {
        receivedStart = start;
        return route;
      },
    };
    const app = express();
    app.use(express.json(), createRouteRouter(generator));
    const server = app.listen(0);

    try {
      await new Promise<void>((resolve) => server.once('listening', resolve));
      const { port } = server.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${port}/route`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ startPoint }),
      });

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(route);
      expect(receivedStart).toEqual(startPoint);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  it('rejects invalid request bodies without calling the generator', async () => {
    const execute = mock(async () => ({
      distanceMeters: 5000,
      targetDistanceMeters: 5000,
      waypoints: [],
    }));

    await withRouteServer({ execute }, async (url) => {
      for (const body of [
        '{}',
        '[]',
        '{"startPoint":null}',
        '{"startPoint":[]}',
        '{"startPoint":{"lat":1}}',
        '{"startPoint":{"lat":"1","lon":2}}',
        '{"startPoint":{"lat":1e999,"lon":2}}',
        '{"startPoint":{"lat":-90.001,"lon":0}}',
        '{"startPoint":{"lat":90.001,"lon":0}}',
        '{"startPoint":{"lat":0,"lon":-180.001}}',
        '{"startPoint":{"lat":0,"lon":180.001}}',
      ]) {
        const response = await postRoute(url, body);
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({
          error: 'Request body must contain a startPoint with numeric lat and lon',
        });
      }
      expect(execute).not.toHaveBeenCalled();
    });
  });

  it('returns a GPX document for route waypoints', async () => {
    await withRouteServer({
      execute: async () => ({
        distanceMeters: 5000,
        targetDistanceMeters: 5000,
        waypoints: [],
      }),
    }, async (url) => {
      const response = await fetch(`${url.slice(0, -'/route'.length)}/download/gpx`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          waypoints: [
            { lat: 46.8, lon: -71.2 },
            { lat: 46.81, lon: -71.21 },
          ],
        }),
      });

      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('application/gpx+xml');
      expect(response.headers.get('content-disposition')).toBe(
        'attachment; filename="route.gpx"'
      );
      expect(await response.text()).toContain(
        '<trkpt lat="46.8" lon="-71.2"></trkpt>'
      );
    });
  });

  it('rejects GPX requests without at least two valid waypoints', async () => {
    await withRouteServer({
      execute: async () => ({
        distanceMeters: 5000,
        targetDistanceMeters: 5000,
        waypoints: [],
      }),
    }, async (url) => {
      for (const body of [
        '{}',
        '{"waypoints":[]}',
        '{"waypoints":[{"lat":46.8,"lon":-71.2}]}',
        '{"waypoints":[{"lat":"46.8","lon":-71.2},{"lat":46.81,"lon":-71.21}]}',
        '{"waypoints":[{"lat":90.1,"lon":0},{"lat":46.81,"lon":-71.21}]}',
      ]) {
        const response = await fetch(`${url.slice(0, -'/route'.length)}/download/gpx`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body,
        });
        expect(response.status).toBe(400);
      }
    });
  });

  it('passes geographic boundary coordinates to the generator', async () => {
    const execute = mock(async (start: RouteCoordinate) => ({
      distanceMeters: 5000,
      targetDistanceMeters: 5000,
      waypoints: [start],
    }));

    await withRouteServer({ execute }, async (url) => {
      for (const startPoint of [{ lat: -90, lon: -180 }, { lat: 90, lon: 180 }]) {
        const response = await postRoute(url, JSON.stringify({ startPoint }));
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
          distanceMeters: 5000,
          targetDistanceMeters: 5000,
          waypoints: [startPoint],
        });
      }
      expect(execute.mock.calls).toEqual([
        [{ lat: -90, lon: -180 }],
        [{ lat: 90, lon: 180 }],
      ]);
    });
  });

  it('maps route generation errors to their HTTP responses', async () => {
    const startPoint = { lat: 46.8, lon: -71.2 };
    const unexpectedError = new Error('Internal details');
    const originalConsoleError = console.error;
    const loggedErrors: unknown[][] = [];
    console.error = (...args: unknown[]) => loggedErrors.push(args);
    try {
      for (const { error, status, message } of [
        { error: new RouteNetworkNotAvailableError('Network unavailable'), status: 404, message: 'Network unavailable' },
        { error: new RouteNotFoundError('No route found'), status: 422, message: 'No route found' },
        { error: unexpectedError, status: 500, message: 'Failed to generate route' },
      ]) {
        const execute = mock(async (_start: RouteCoordinate): Promise<never> => {
          throw error;
        });
        await withRouteServer({ execute }, async (url) => {
          const response = await postRoute(url, JSON.stringify({ startPoint }));
          expect(response.status).toBe(status);
          expect(await response.json()).toEqual({ error: message });
          expect(execute).toHaveBeenCalledTimes(1);
          expect(execute).toHaveBeenCalledWith(startPoint);
        });
      }
    } finally {
      console.error = originalConsoleError;
    }
    expect(loggedErrors).toEqual([['Failed to generate route:', unexpectedError]]);
  });
});

async function withRouteServer(
  generator: RouteGenerator,
  run: (url: string) => Promise<void>
): Promise<void> {
  const app = express();
  app.use(express.json(), createRouteRouter(generator));
  const server = app.listen(0);
  try {
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    await run(`http://127.0.0.1:${port}/route`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function postRoute(url: string, body: string): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
}
