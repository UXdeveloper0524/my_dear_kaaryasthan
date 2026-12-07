const DEV_DATABASE = 'kaaryasthan_dev';
const CONFIRM = '--i-understand-this-is-not-dev';

export function migrationTarget(
  args: string[],
  configuredName: string | undefined,
): string {
  let selected: string | undefined;
  let confirmed = false;
  let apply = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--database' && selected === undefined) {
      selected = args[++index];
      if (!selected || selected.startsWith('--'))
        throw new Error('Invalid database name');
    } else if (arg === CONFIRM && !confirmed) confirmed = true;
    else if (arg === '--apply' && !apply) apply = true;
    else throw new Error('Invalid migration arguments');
  }
  if (!apply) throw new Error('Pass --apply to run the index migration');
  if (selected !== undefined && !/^[A-Za-z0-9_-]{1,63}$/.test(selected))
    throw new Error('Invalid database name');
  if (confirmed && !selected)
    throw new Error('--database is required with the confirmation flag');
  const name = selected ?? configuredName;
  if (!name) throw new Error('MONGODB_DB_NAME is required');
  if (name !== DEV_DATABASE && (!selected || !confirmed))
    throw new Error(
      `A non-dev database requires --database <name> and ${CONFIRM}`,
    );
  return name;
}

export function safeMigrationError(error: unknown): string {
  const message =
    error instanceof Error ? error.message : 'Index migration failed';
  return message.replace(
    /mongodb(?:\+srv)?:\/\/[^\s]+/gi,
    '[redacted connection string]',
  );
}
