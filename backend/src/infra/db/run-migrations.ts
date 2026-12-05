import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { allMigrations } from '../../../migrations/index.ts';
import { loadEnvConfig } from '../../config/env.ts';
import { openDatabase } from './connection.ts';
import { runMigrations } from './migrator.ts';

export const executeMigrationsCli = (): readonly string[] => {
  const env = loadEnvConfig();
  const db = openDatabase(env.dbPath);
  try {
    return runMigrations(db, allMigrations);
  } finally {
    db.close();
  }
};

const isDirectExecution = (): boolean => {
  const entry = process.argv[1];
  return entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href;
};

if (isDirectExecution()) {
  const applied = executeMigrationsCli();
  const summary =
    applied.length === 0
      ? 'No pending migrations.'
      : `Applied ${applied.length} migration(s): ${applied.join(', ')}`;
  console.log(summary);
}
