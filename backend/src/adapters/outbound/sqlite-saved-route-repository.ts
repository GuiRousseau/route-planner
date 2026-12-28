import { Database } from 'bun:sqlite';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { SavedRoute, SavedRouteInput, SavedRouteRepository } from '../../application/ports/outbound/saved-route-repository.ts';

const coordinate = z.object({ lat: z.number(), lon: z.number() });
const storedRoute = z.object({
  startPoint: coordinate,
  distanceMeters: z.number(),
  targetDistanceMeters: z.number(),
  waypoints: z.array(coordinate),
});

interface RouteRow {
  id: string;
  name: string | null;
  notes: string;
  route: string;
}

function fromRow(row: RouteRow): SavedRoute {
  return {
    id: row.id,
    name: row.name,
    notes: row.notes,
    ...storedRoute.parse(JSON.parse(row.route)),
  };
}

export class SqliteSavedRouteRepository implements SavedRouteRepository {
  private readonly db: Database;

  constructor(path: string) {
    this.db = new Database(path, { create: true, strict: true });
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS saved_routes (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT,
        notes TEXT NOT NULL,
        route TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS saved_routes_user_id ON saved_routes(user_id);
    `);
  }

  async create(userId: string, route: SavedRouteInput): Promise<SavedRoute> {
    const id = randomUUID();
    const { name, notes, ...data } = route;
    this.db.query('INSERT INTO saved_routes (id, user_id, name, notes, route) VALUES (?, ?, ?, ?, ?)')
      .run(id, userId, name, notes, JSON.stringify(data));
    return { id, ...route };
  }

  async list(userId: string, search = ''): Promise<SavedRoute[]> {
    const query = search.toLowerCase();
    return this.db.query<RouteRow, [string]>(
      'SELECT id, name, notes, route FROM saved_routes WHERE user_id = ? ORDER BY rowid DESC'
    ).all(userId)
      .filter((row) => [row.id, row.name ?? '', row.notes].some((value) => value.toLowerCase().includes(query)))
      .map(fromRow);
  }

  async get(userId: string, id: string): Promise<SavedRoute | null> {
    const row = this.db.query<RouteRow, [string, string]>(
      'SELECT id, name, notes, route FROM saved_routes WHERE user_id = ? AND id = ?'
    ).get(userId, id);
    return row ? fromRow(row) : null;
  }

  async update(userId: string, id: string, changes: Partial<Pick<SavedRouteInput, 'name' | 'notes'>>): Promise<SavedRoute | null> {
    const update = this.db.transaction(() => {
      const row = this.db.query<RouteRow, [string, string]>(
        'SELECT id, name, notes, route FROM saved_routes WHERE user_id = ? AND id = ?'
      ).get(userId, id);
      if (!row) return null;
      const name = changes.name === undefined ? row.name : changes.name;
      const notes = changes.notes === undefined ? row.notes : changes.notes;
      this.db.query('UPDATE saved_routes SET name = ?, notes = ? WHERE user_id = ? AND id = ?')
        .run(name, notes, userId, id);
      return fromRow({ ...row, name, notes });
    });
    return update();
  }

  async delete(userId: string, id: string): Promise<boolean> {
    return this.db.query('DELETE FROM saved_routes WHERE user_id = ? AND id = ?')
      .run(userId, id).changes > 0;
  }

  async deleteByUserId(userId: string): Promise<void> {
    this.db.query('DELETE FROM saved_routes WHERE user_id = ?').run(userId);
  }

  close(): void {
    this.db.close();
  }
}
