import { Database } from 'bun:sqlite';

interface ProfilePicture {
  contentType: string;
  data: Uint8Array;
}

interface ProfileRow {
  name: string;
  picture_type: string | null;
  picture_data: Uint8Array | null;
}

export class SqliteProfileRepository {
  constructor(private readonly database: Database) {
    database.run('PRAGMA secure_delete = ON');
    database.run(`
      CREATE TABLE IF NOT EXISTS profiles (
        user_id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        picture_type TEXT,
        picture_data BLOB,
        CHECK ((picture_type IS NULL) = (picture_data IS NULL))
      )
    `);
  }

  get(userId: string): { name: string; picture: ProfilePicture | null } | null {
    const row = this.database.query<ProfileRow, [string]>(
      'SELECT name, picture_type, picture_data FROM profiles WHERE user_id = ?'
    ).get(userId);
    if (!row) return null;
    return {
      name: row.name,
      picture: row.picture_type !== null && row.picture_data !== null
        ? { contentType: row.picture_type, data: row.picture_data }
        : null,
    };
  }

  save(userId: string, name: string, picture: ProfilePicture | null): void {
    this.database.run(`
      INSERT INTO profiles (user_id, name, picture_type, picture_data)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        name = excluded.name,
        picture_type = COALESCE(excluded.picture_type, profiles.picture_type),
        picture_data = COALESCE(excluded.picture_data, profiles.picture_data)
    `, [userId, name, picture?.contentType ?? null, picture?.data ?? null]);
  }

  deleteByUserId(userId: string): void {
    this.database.run('DELETE FROM profiles WHERE user_id = ?', [userId]);
  }
}
