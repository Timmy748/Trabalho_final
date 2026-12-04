import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import { parseJsonColumn, toBool } from '../../infra/db/helpers.js';
import type {
  AuthUsersPort,
  CreateAuthUserInput,
  CreateRefreshTokenInput,
  RefreshTokenRecord,
  RefreshTokensRepository,
  UserAuthRecord,
} from './dtos.js';

type SqliteRow = Readonly<Record<string, SQLOutputValue>>;

const asNumber = (value: SQLOutputValue | undefined, fieldName: string): number => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  throw new Error(`Expected numeric column "${fieldName}" in SQLite row`);
};

const asString = (value: SQLOutputValue | undefined, fieldName: string): string => {
  if (typeof value === 'string') {
    return value;
  }
  throw new Error(`Expected string column "${fieldName}" in SQLite row`);
};

const asNullableString = (value: SQLOutputValue | undefined, fieldName: string): string | null => {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string') {
    return value;
  }
  throw new Error(`Expected nullable string column "${fieldName}" in SQLite row`);
};

const mapUserAuthRow = (row: SqliteRow): UserAuthRecord => {
  const preferencesRaw = asString(row.preferences, 'preferences');
  const parsedPreferences = parseJsonColumn<Readonly<Record<string, unknown>>>(
    preferencesRaw,
    Object.freeze({}),
  );

  return Object.freeze({
    id: asNumber(row.id, 'id'),
    email: asString(row.email, 'email'),
    username: asString(row.username, 'username'),
    passwordHash: asString(row.password_hash, 'password_hash'),
    profilePicture: asNullableString(row.profile_picture, 'profile_picture'),
    preferences: Object.freeze({ ...parsedPreferences }),
    role: asString(row.role, 'role'),
    active: toBool(asNumber(row.active, 'active')),
    createdAt: asString(row.created_at, 'created_at'),
    updatedAt: asString(row.updated_at, 'updated_at'),
  });
};

const mapRefreshTokenRow = (row: SqliteRow): RefreshTokenRecord =>
  Object.freeze({
    id: asNumber(row.id, 'id'),
    tokenHash: asString(row.token_hash, 'token_hash'),
    userId: asNumber(row.user_id, 'user_id'),
    revoked: toBool(asNumber(row.revoked, 'revoked')),
    expiresAt: asString(row.expires_at, 'expires_at'),
    createdAt: asString(row.created_at, 'created_at'),
  });

const USER_SELECT_COLUMNS =
  'id, email, username, password_hash, profile_picture, preferences, role, active, created_at, updated_at';

const REFRESH_TOKEN_SELECT_COLUMNS =
  'id, token_hash, user_id, revoked, expires_at, created_at';

/**
 * Creates a SQLite-backed RefreshTokensRepository bound to a single UoW connection.
 */
export const createRefreshTokensRepository = (db: DatabaseSync): RefreshTokensRepository => {
  const insertStmt = db.prepare(
    `INSERT INTO refresh_token (token_hash, user_id, revoked, expires_at, created_at)
     VALUES (?, ?, 0, ?, ?)
     RETURNING ${REFRESH_TOKEN_SELECT_COLUMNS}`,
  );
  const findByHashStmt = db.prepare(
    `SELECT ${REFRESH_TOKEN_SELECT_COLUMNS}
     FROM refresh_token
     WHERE token_hash = ?`,
  );
  const revokeByIdStmt = db.prepare('UPDATE refresh_token SET revoked = 1 WHERE id = ?');
  const revokeAllForUserStmt = db.prepare(
    'UPDATE refresh_token SET revoked = 1 WHERE user_id = ? AND revoked = 0',
  );

  return Object.freeze({
    create: (input: CreateRefreshTokenInput): RefreshTokenRecord => {
      const row = insertStmt.get(
        input.tokenHash,
        input.userId,
        input.expiresAt,
        input.createdAt,
      );
      if (row === undefined) {
        throw new Error('Failed to insert refresh_token row');
      }
      return mapRefreshTokenRow(row);
    },

    findByTokenHash: (tokenHash: string): RefreshTokenRecord | null => {
      const row = findByHashStmt.get(tokenHash);
      return row === undefined ? null : mapRefreshTokenRow(row);
    },

    revokeById: (id: number): void => {
      revokeByIdStmt.run(id);
    },

    revokeAllForUser: (userId: number): void => {
      revokeAllForUserStmt.run(userId);
    },
  });
};

/**
 * Creates a standalone SQLite-backed AuthUsersPort for auth module queries and registration.
 */
export const createAuthUsersSqlRepository = (db: DatabaseSync): AuthUsersPort => {
  const findByEmailStmt = db.prepare(
    `SELECT ${USER_SELECT_COLUMNS}
     FROM users
     WHERE LOWER(email) = LOWER(?)`,
  );
  const findByIdStmt = db.prepare(
    `SELECT ${USER_SELECT_COLUMNS}
     FROM users
     WHERE id = ?`,
  );
  const insertUserStmt = db.prepare(
    `INSERT INTO users (email, username, password_hash, profile_picture, preferences, role, active, created_at, updated_at)
     VALUES (?, ?, ?, NULL, '{}', ?, 1, ?, ?)
     RETURNING ${USER_SELECT_COLUMNS}`,
  );

  return Object.freeze({
    findByEmail: (email: string): UserAuthRecord | null => {
      const normalizedEmail = email.trim().toLowerCase();
      const row = findByEmailStmt.get(normalizedEmail);
      return row === undefined ? null : mapUserAuthRow(row);
    },

    findById: (id: number): UserAuthRecord | null => {
      const row = findByIdStmt.get(id);
      return row === undefined ? null : mapUserAuthRow(row);
    },

    createUser: (input: CreateAuthUserInput): UserAuthRecord => {
      const normalizedEmail = input.email.trim().toLowerCase();
      const row = insertUserStmt.get(
        normalizedEmail,
        input.username,
        input.passwordHash,
        input.role,
        input.nowIso,
        input.nowIso,
      );
      if (row === undefined) {
        throw new Error('Failed to insert user row');
      }
      return mapUserAuthRow(row);
    },
  });
};
