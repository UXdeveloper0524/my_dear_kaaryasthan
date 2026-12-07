import { describe, expect, it } from 'vitest';
import { guardedDb } from './guarded-db.js';
import { Role } from '../modules/tenant/models.js';

describe('guarded driver query', () => {
  it('rejects executable filter operators and unsafe sort keys before a database call', async () => {
    const repo = guardedDb(Role);
    await expect(repo.find({ $where: 'true' })).rejects.toThrow(
      'Unsafe database operator',
    );
    await expect(repo.find({ name: { $regex: '.*' } })).rejects.toThrow(
      'Unsafe database operator',
    );
    expect(() => repo.find({}).sort({ $where: 1 })).toThrow('Unsafe sort');
    expect(() => repo.find({}).sort({ 'nested.field': 1 })).toThrow(
      'Unsafe sort',
    );
    expect(() => repo.find({}).sort({ _id: 2 as 1 })).toThrow('Unsafe sort');
  });
});
