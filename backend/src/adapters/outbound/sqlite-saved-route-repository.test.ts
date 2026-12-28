import { describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SqliteSavedRouteRepository } from './sqlite-saved-route-repository.ts';

const route = {
  name: 'Morning',
  notes: 'Along the river',
  startPoint: { lat: 46.8139, lon: -71.208 },
  distanceMeters: 4987.123456,
  targetDistanceMeters: 5000,
  waypoints: [
    { lat: 46.8139, lon: -71.208 },
    { lat: 46.82, lon: -71.22 },
    { lat: 46.8139, lon: -71.208 },
  ],
};

describe('SQLite saved routes', () => {
  it('persists exact route data across repository instances and allows duplicate names', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'saved-routes-'));
    const path = join(directory, 'routes.sqlite');
    try {
      const first = new SqliteSavedRouteRepository(path);
      const saved = await first.create('user-a', route);
      const duplicate = await first.create('user-a', route);
      expect(duplicate.id).not.toBe(saved.id);
      first.close();

      const reopened = new SqliteSavedRouteRepository(path);
      try {
        expect(await reopened.get('user-a', saved.id)).toEqual({ id: saved.id, ...route });
        expect(await reopened.list('user-a')).toHaveLength(2);
      } finally {
        reopened.close();
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('isolates every operation by owner and deletes only that owner’s routes', async () => {
    const repository = new SqliteSavedRouteRepository(':memory:');
    try {
      const a = await repository.create('user-a', route);
      const b = await repository.create('user-b', { ...route, name: null });
      expect(await repository.get('user-b', a.id)).toBeNull();
      expect(await repository.update('user-b', a.id, { notes: 'changed' })).toBeNull();
      expect(await repository.delete('user-b', a.id)).toBe(false);
      expect(await repository.list('user-b')).toEqual([b]);
      await repository.deleteByUserId('user-a');
      await repository.deleteByUserId('user-a');
      expect(await repository.get('user-a', a.id)).toBeNull();
      expect(await repository.get('user-b', b.id)).toEqual(b);
    } finally {
      repository.close();
    }
  });

  it('searches name, ID and notes literally within the owner’s routes and updates metadata', async () => {
    const repository = new SqliteSavedRouteRepository(':memory:');
    try {
      const saved = await repository.create('user-a', route);
      await repository.create('user-b', route);
      expect(await repository.list('user-a', 'MORNING')).toEqual([saved]);
      expect(await repository.list('user-a', saved.id)).toEqual([saved]);
      expect(await repository.list('user-a', 'RIVER')).toEqual([saved]);
      expect(await repository.list('user-a', '%')).toEqual([]);
      const updated = await repository.update('user-a', saved.id, { name: null, notes: 'New notes' });
      expect(updated).toEqual({ ...saved, name: null, notes: 'New notes' });
      expect(await repository.list('user-a', 'new notes')).toEqual([updated]);
      const accented = await repository.update('user-a', saved.id, { name: 'Été' });
      expect(await repository.list('user-a', 'été')).toEqual([accented]);
      expect(await repository.delete('user-a', saved.id)).toBe(true);
      expect(await repository.delete('user-a', saved.id)).toBe(false);
    } finally {
      repository.close();
    }
  });
});
