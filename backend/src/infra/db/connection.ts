import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const IN_MEMORY_PATH = ':memory:';

export const openDatabase = (dbPath: string): DatabaseSync => {
  const isMemory = dbPath === IN_MEMORY_PATH;
  if (!isMemory) {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  if (!isMemory) {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  return db;
};
