import { describe, expect, it } from 'vitest';
import { migrationTarget, safeMigrationError } from './migration-target.js';

describe('index migration target', () => {
  it('uses only the configured development database by default', () => {
    expect(migrationTarget(['--apply'], 'kaaryasthan_dev')).toBe(
      'kaaryasthan_dev',
    );
    expect(() => migrationTarget(['--apply'], 'kaaryasthan_prod')).toThrow(
      'non-dev',
    );
    expect(() => migrationTarget([], 'kaaryasthan_dev')).toThrow('--apply');
  });
  it('requires an explicit name and confirmation for non-dev', () => {
    expect(() =>
      migrationTarget(
        ['--apply', '--database', 'kaaryasthan_preview'],
        'kaaryasthan_dev',
      ),
    ).toThrow('non-dev');
    expect(() =>
      migrationTarget(
        ['--apply', '--i-understand-this-is-not-dev'],
        'kaaryasthan_dev',
      ),
    ).toThrow('--database');
    expect(
      migrationTarget(
        [
          '--apply',
          '--database',
          'kaaryasthan_preview',
          '--i-understand-this-is-not-dev',
        ],
        'kaaryasthan_dev',
      ),
    ).toBe('kaaryasthan_preview');
  });
  it('rejects malformed, repeated and unexpected arguments', () => {
    for (const args of [
      ['--apply', '--database'],
      ['--apply', '--database', 'bad/name'],
      ['--apply', '--apply'],
      [
        '--apply',
        '--database',
        'kaaryasthan_dev',
        '--database',
        'kaaryasthan_prod',
      ],
      ['--apply', '--unknown'],
    ])
      expect(() => migrationTarget(args, 'kaaryasthan_dev')).toThrow();
  });
  it('redacts a connection string from migration errors', () => {
    expect(
      safeMigrationError(
        new Error(
          'Could not parse mongodb+srv://user:example@cluster.invalid/db',
        ),
      ),
    ).toBe('Could not parse [redacted connection string]');
  });
});
