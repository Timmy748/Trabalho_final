import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { allMigrations } from '../../../migrations/index.js';
import { loadEnvConfig } from '../../config/env.js';
import { openDatabase } from './connection.js';
import { runMigrations } from './migrator.js';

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
