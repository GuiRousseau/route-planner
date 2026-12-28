import { describe, expect, it } from 'bun:test';
import express from 'express';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRouteRouter } from '../adapters/http/route.ts';
import { createSavedRouteRouter } from '../adapters/http/saved-route.ts';
import { SqliteSavedRouteRepository } from '../adapters/outbound/sqlite-saved-route-repository.ts';

const route = {
  name: 'Rivière',
  notes: 'Morning loop',
  startPoint: { lat: 46.8139, lon: -71.208 },
  distanceMeters: 4987.123456,
  targetDistanceMeters: 5000,
  waypoints: [
    { lat: 46.8139, lon: -71.208 },
    { lat: 46.82, lon: -71.22 },
    { lat: 46.8139, lon: -71.208 },
  ],
};

describe('saved routes HTTP and SQLite integration', () => {
  it('survives reopening, isolates owners, exports geometry and removes an owner’s routes', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'saved-routes-http-'));
    const path = join(directory, 'routes.sqlite');
    let id = '';
    try {
      await withServer(path, async (url) => {
        expect((await request(url, '/saved-routes')).status).toBe(401);
        const response = await request(url, '/saved-routes', 'user-a', 'POST', route);
        expect(response.status).toBe(201);
        const saved = await response.json();
        expect(saved).toEqual({ id: expect.any(String), ...route });
        id = saved.id;
        const duplicate = await (await request(url, '/saved-routes', 'user-a', 'POST', route)).json();
        expect(duplicate.id).not.toBe(id);
        expect((await request(url, '/saved-routes', 'user-b', 'POST', route)).status).toBe(201);
      });

      await withServer(path, async (url, repository) => {
        const reopened = await (await request(url, `/saved-routes/${id}`, 'user-a')).json();
        expect(reopened).toEqual({ id, ...route });
        for (const search of ['RIVIÈRE', id, 'morning']) {
          expect((await (await request(url, `/saved-routes?q=${encodeURIComponent(search)}`, 'user-a')).json())
            .some((saved: { id: string }) => saved.id === id)).toBe(true);
        }
        for (const method of ['GET', 'PATCH', 'DELETE']) {
          const response = await request(url, `/saved-routes/${id}`, 'user-b', method,
            method === 'PATCH' ? { notes: 'changed' } : undefined);
          expect(response.status).toBe(404);
        }
        const exportResponse = await request(url, '/download/gpx', undefined, 'POST', { waypoints: reopened.waypoints });
        expect(exportResponse.status).toBe(200);
        const gpx = await exportResponse.text();
        for (const { lat, lon } of route.waypoints) {
          expect(gpx).toContain(`<trkpt lat="${lat}" lon="${lon}"></trkpt>`);
        }
        const updated = await request(url, `/saved-routes/${id}`, 'user-a', 'PATCH', { notes: 'Updated' });
        expect(await updated.json()).toEqual({ ...reopened, notes: 'Updated' });
        expect((await request(url, `/saved-routes/${id}`, 'user-a', 'DELETE')).status).toBe(204);
        expect((await request(url, `/saved-routes/${id}`, 'user-a')).status).toBe(404);
        await repository.deleteByUserId('user-a');
        await repository.deleteByUserId('user-a');
        expect(await (await request(url, '/saved-routes', 'user-a')).json()).toEqual([]);
        expect(await (await request(url, '/saved-routes', 'user-b')).json()).toHaveLength(1);
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

async function withServer(
  path: string,
  run: (url: string, repository: SqliteSavedRouteRepository) => Promise<void>,
): Promise<void> {
  const repository = new SqliteSavedRouteRepository(path);
  const app = express();
  app.use(express.json());
  app.use(createSavedRouteRouter(repository, async (request) => request.header('test-user') ?? null));
  app.use(createRouteRouter({ execute: async () => route }));
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', resolve));
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, repository);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    repository.close();
  }
}

function request(url: string, path: string, user?: string, method = 'GET', body?: unknown): Promise<Response> {
  return fetch(url + path, {
    method,
    headers: { 'content-type': 'application/json', ...(user ? { 'test-user': user } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
