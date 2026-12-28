import { describe, expect, it } from 'bun:test';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { SqliteSavedRouteRepository } from '../outbound/sqlite-saved-route-repository.ts';
import { createSavedRouteRouter } from './saved-route.ts';

const route = {
  name: 'Morning',
  notes: 'River',
  startPoint: { lat: 46.8, lon: -71.2 },
  distanceMeters: 4987.5,
  targetDistanceMeters: 5000,
  waypoints: [{ lat: 46.8, lon: -71.2 }, { lat: 46.81, lon: -71.21 }],
};

describe('saved route API', () => {
  it('requires an authenticated owner and isolates CRUD and search', async () => {
    await withServer(async (url) => {
      expect((await request(url, 'GET', '/saved-routes')).status).toBe(401);
      const created = await request(url, 'POST', '/saved-routes', 'a', route);
      expect(created.status).toBe(201);
      const saved = await created.json();
      expect(saved).toEqual({ id: expect.any(String), ...route });
      expect(await (await request(url, 'GET', '/saved-routes?q=RIVER', 'a')).json()).toEqual([saved]);
      expect(await (await request(url, 'GET', '/saved-routes', 'b')).json()).toEqual([]);
      for (const method of ['GET', 'PATCH', 'DELETE']) {
        expect((await request(url, method, `/saved-routes/${saved.id}`, 'b', method === 'PATCH' ? { notes: 'stolen' } : undefined)).status).toBe(404);
      }
      const updated = await request(url, 'PATCH', `/saved-routes/${saved.id}`, 'a', { name: null, notes: 'Updated' });
      expect(await updated.json()).toEqual({ ...saved, name: null, notes: 'Updated' });
      expect((await request(url, 'DELETE', `/saved-routes/${saved.id}`, 'a')).status).toBe(204);
      expect((await request(url, 'GET', `/saved-routes/${saved.id}`, 'a')).status).toBe(404);
    });
  });

  it('rejects invalid geometry and owner or route-data changes', async () => {
    await withServer(async (url) => {
      for (const body of [
        { ...route, userId: 'b' },
        { ...route, startPoint: { lat: 91, lon: 0 } },
        { ...route, waypoints: [route.startPoint] },
        { ...route, distanceMeters: -1 },
      ]) {
        expect((await request(url, 'POST', '/saved-routes', 'a', body)).status).toBe(400);
      }
      const saved = await (await request(url, 'POST', '/saved-routes', 'a', route)).json();
      for (const body of [{}, { userId: 'b' }, { waypoints: route.waypoints }]) {
        expect((await request(url, 'PATCH', `/saved-routes/${saved.id}`, 'a', body)).status).toBe(400);
      }
    });
  });
});

async function withServer(run: (url: string) => Promise<void>): Promise<void> {
  const repository = new SqliteSavedRouteRepository(':memory:');
  const app = express();
  app.use(express.json(), createSavedRouteRouter(repository, async (request) => request.header('test-user') ?? null));
  const server = app.listen(0);
  try {
    await new Promise<void>((resolve) => server.once('listening', resolve));
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    repository.close();
  }
}

function request(url: string, method: string, path: string, user?: string, body?: unknown): Promise<Response> {
  return fetch(url + path, {
    method,
    headers: { 'content-type': 'application/json', ...(user ? { 'test-user': user } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
