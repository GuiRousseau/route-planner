import { describe, expect, it } from 'bun:test';
import { Database } from 'bun:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SqliteProfileRepository } from './sqlite-profile-repository.ts';

describe('SqliteProfileRepository', () => {
  it('stores profiles separately and preserves a picture when only the name changes', () => {
    const database = new Database(':memory:');
    const repository = new SqliteProfileRepository(database);
    const picture = { contentType: 'image/png', data: new Uint8Array([1, 2, 3]) };

    repository.save('alice', 'Alice', picture);
    repository.save('bob', 'Bob', null);
    repository.save('alice', 'Alice Updated', null);

    expect(repository.get('alice')).toEqual({ name: 'Alice Updated', picture });
    expect(repository.get('bob')).toEqual({ name: 'Bob', picture: null });
    expect(repository.get('unknown')).toBeNull();
    database.close();
  });

  it('replaces pictures and deletes only the selected profile, including its picture', () => {
    const database = new Database(':memory:');
    const repository = new SqliteProfileRepository(database);
    repository.save('alice', 'Alice', { contentType: 'image/png', data: new Uint8Array([1]) });
    repository.save('bob', 'Bob', null);
    repository.save('alice', 'Alice', { contentType: 'image/jpeg', data: new Uint8Array([2]) });
    expect(repository.get('alice')?.picture).toEqual({ contentType: 'image/jpeg', data: new Uint8Array([2]) });

    repository.deleteByUserId('alice');
    repository.deleteByUserId('alice');
    expect(repository.get('alice')).toBeNull();
    expect(repository.get('bob')?.name).toBe('Bob');
    database.close();
  });

  it('retains a profile and its picture when the database is reopened', () => {
    const directory = mkdtempSync(join(tmpdir(), 'route-planner-profile-'));
    const path = join(directory, 'profiles.sqlite');
    try {
      const first = new Database(path);
      new SqliteProfileRepository(first).save('alice', 'Alice', {
        contentType: 'image/png',
        data: new Uint8Array([1, 2, 3]),
      });
      first.close();
      const second = new Database(path);
      expect(new SqliteProfileRepository(second).get('alice')).toEqual({
        name: 'Alice',
        picture: { contentType: 'image/png', data: new Uint8Array([1, 2, 3]) },
      });
      second.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('persists picture replacement and account-scoped deletion across reopenings', () => {
    const directory = mkdtempSync(join(tmpdir(), 'route-planner-profile-'));
    const path = join(directory, 'profiles.sqlite');
    try {
      const first = new Database(path);
      const repository = new SqliteProfileRepository(first);
      repository.save('alice', 'Alice', { contentType: 'image/png', data: new Uint8Array([1]) });
      repository.save('bob', 'Bob', { contentType: 'image/png', data: new Uint8Array([2]) });
      repository.save('alice', 'Alice', { contentType: 'image/jpeg', data: new Uint8Array([3, 4]) });
      first.close();

      const second = new Database(path);
      const reopened = new SqliteProfileRepository(second);
      expect(reopened.get('alice')?.picture).toEqual({ contentType: 'image/jpeg', data: new Uint8Array([3, 4]) });
      reopened.deleteByUserId('alice');
      second.close();

      const third = new Database(path);
      const afterDeletion = new SqliteProfileRepository(third);
      expect(afterDeletion.get('alice')).toBeNull();
      expect(afterDeletion.get('bob')).toEqual({
        name: 'Bob',
        picture: { contentType: 'image/png', data: new Uint8Array([2]) },
      });
      third.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
