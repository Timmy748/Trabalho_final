import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { fromBool, parseJsonColumn, toBool } from '../../infra/db/helpers.ts';
import type { RepositoryRegistry, UnitOfWork } from '../../infra/db/uow.ts';
import type {
  UserEntity,
  UserPlanDto,
  UserPreferences,
  UserRole,
} from './dtos.ts';

export interface CreateUserRecord {
  readonly email: string;
  readonly username: string;
  readonly passwordHash: string;
  readonly profilePicture?: string | null;
  readonly preferences?: UserPreferences;
  readonly role?: string;
  readonly active?: boolean;
  readonly createdAt?: string;
  readonly updatedAt?: string;
  readonly nowIso?: string;
}

export interface UpdateUserProfileRecord {
  readonly username?: string;
  readonly preferences?: UserPreferences;
  readonly profilePicture?: string | null;
  readonly passwordHash?: string;
  readonly updatedAt: string;
}

export interface ListUsersFilter {
  readonly page: number;
  readonly limit: number;
  readonly role?: UserRole;
  readonly active?: boolean;
  readonly search?: string;
}

export interface ListUsersResult {
  readonly items: readonly UserEntity[];
  readonly total: number;
}

export interface AdminUpdateUserRecord {
  readonly role?: UserRole;
  readonly active?: boolean;
  readonly updatedAt: string;
}

export interface UpdateAdminCredentialsRecord {
  readonly email: string;
  readonly passwordHash: string;
  readonly updatedAt: string;
}

export interface UsersRepository {
  readonly findById: (id: number) => UserEntity | null;
  readonly findByEmail: (email: string) => UserEntity | null;
  readonly createUser: (input: CreateUserRecord) => UserEntity;
  readonly updateProfile: (userId: number, input: UpdateUserProfileRecord) => UserEntity | null;
  readonly updateAdminCredentials: (
    userId: number,
    input: UpdateAdminCredentialsRecord,
  ) => UserEntity | null;
  readonly softDeleteUser: (userId: number, updatedAt: string) => boolean;
  readonly listUsers: (filter: ListUsersFilter) => ListUsersResult;
  readonly adminUpdateUser: (userId: number, input: AdminUpdateUserRecord) => UserEntity | null;
  readonly revokeAllUserRefreshTokens: (userId: number) => number;
}

export interface PlanSummary {
  readonly id: number;
  readonly name: string;
  readonly value: number;
}

export interface CreateUserPlanRecord {
  readonly userId: number;
  readonly planId: number;
  readonly paymentValue: number;
  readonly createdAt: string;
  readonly expiresAt: string;
}

export interface UserPlansRepository {
  readonly findActivePlanByUserId: (userId: number, nowIso: string) => UserPlanDto | null;
  readonly findActivePlanByUserIdAndPlanId: (
    userId: number,
    planId: number,
    nowIso: string,
  ) => UserPlanDto | null;
  readonly findPlanExistsAndValue: (planId: number) => PlanSummary | null;
  readonly expireActivePlansForUser: (userId: number, nowIso: string) => number;
  readonly createUserPlan: (input: CreateUserPlanRecord) => UserPlanDto;
  readonly hasActiveAccessToCourse: (userId: number, courseId: number, nowIso: string) => boolean;
}

type SqliteRow = Readonly<Record<string, unknown>>;

interface SqlClause {
  readonly clause: string;
  readonly params: readonly SQLInputValue[];
}

const USER_SELECT_COLUMNS =
  'id, email, username, password_hash, profile_picture, preferences, role, active, created_at, updated_at';

const USER_PLAN_SELECT_COLUMNS =
  'up.id, up.user_id, up.plan_id, p.name AS plan_name, up.payment_value, up.created_at, up.expires_at';

const mapUserRow = (row: SqliteRow): UserEntity => {
  const rawPreferences = typeof row.preferences === 'string' ? row.preferences : null;
  const parsedPreferences = parseJsonColumn<UserPreferences>(rawPreferences, {});
  const frozenPreferences = Object.freeze({ ...parsedPreferences });
  const role: UserRole = row.role === 'admin' ? 'admin' : 'student';

  return Object.freeze({
    id: Number(row.id),
    email: String(row.email),
    username: String(row.username),
    passwordHash: String(row.password_hash),
    profilePicture: typeof row.profile_picture === 'string' ? row.profile_picture : null,
    preferences: frozenPreferences,
    role,
    active: toBool(Number(row.active)),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  });
};

const mapUserPlanRow = (row: SqliteRow): UserPlanDto =>
  Object.freeze({
    id: Number(row.id),
    user_id: Number(row.user_id),
    plan_id: Number(row.plan_id),
    plan_name: String(row.plan_name),
    payment_value: Number(row.payment_value),
    created_at: String(row.created_at),
    expires_at: String(row.expires_at),
  });

const escapeLikePattern = (raw: string): string =>
  raw.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');

const buildListUsersWhere = (filter: ListUsersFilter): SqlClause => {
  const trimmedSearch = filter.search?.trim();

  const conditions: readonly SqlClause[] = [
    ...(filter.role !== undefined ? [{ clause: 'role = ?', params: [filter.role] }] : []),
    ...(filter.active !== undefined
      ? [{ clause: 'active = ?', params: [fromBool(filter.active)] }]
      : []),
    ...(trimmedSearch !== undefined && trimmedSearch.length > 0
      ? [
          {
            clause: "(email LIKE ? ESCAPE '\\' OR username LIKE ? ESCAPE '\\')",
            params: [`%${escapeLikePattern(trimmedSearch)}%`, `%${escapeLikePattern(trimmedSearch)}%`],
          },
        ]
      : []),
  ];

  if (conditions.length === 0) {
    return { clause: '', params: [] };
  }

  return {
    clause: `WHERE ${conditions.map((item) => item.clause).join(' AND ')}`,
    params: conditions.flatMap((item) => item.params),
  };
};

export const createUsersRepository = (db: DatabaseSync): UsersRepository => {
  const findById = (id: number): UserEntity | null => {
    const row = db
      .prepare(`SELECT ${USER_SELECT_COLUMNS} FROM users WHERE id = ?`)
      .get(id) as SqliteRow | undefined;

    return row !== undefined ? mapUserRow(row) : null;
  };

  const findByEmail = (email: string): UserEntity | null => {
    const normalizedEmail = email.trim().toLowerCase();
    const row = db
      .prepare(`SELECT ${USER_SELECT_COLUMNS} FROM users WHERE LOWER(email) = LOWER(?)`)
      .get(normalizedEmail) as SqliteRow | undefined;

    return row !== undefined ? mapUserRow(row) : null;
  };

  const createUser = (input: CreateUserRecord): UserEntity => {
    const normalizedEmail = input.email.trim().toLowerCase();
    const preferencesJson = JSON.stringify(input.preferences ?? {});
    const role: UserRole =
      input.role === undefined || input.role === 'student'
        ? 'student'
        : input.role === 'admin'
          ? 'admin'
          : ((): never => {
              throw new Error(`Invalid user role: "${input.role}"`);
            })();
    const active = fromBool(input.active ?? true);
    const createdAt = input.createdAt ?? input.nowIso;
    const updatedAt = input.updatedAt ?? input.nowIso ?? createdAt;

    if (createdAt === undefined || updatedAt === undefined) {
      throw new Error('CreateUserRecord requires createdAt/updatedAt or nowIso');
    }

    const result = db
      .prepare(
        `INSERT INTO users (
          email, username, password_hash, profile_picture, preferences, role, active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        normalizedEmail,
        input.username,
        input.passwordHash,
        input.profilePicture ?? null,
        preferencesJson,
        role,
        active,
        createdAt,
        updatedAt,
      );

    const created = findById(Number(result.lastInsertRowid));
    if (created === null) {
      throw new Error('Failed to load newly created user');
    }
    return created;
  };

  const updateProfile = (userId: number, input: UpdateUserProfileRecord): UserEntity | null => {
    const assignments: readonly SqlClause[] = [
      ...(input.username !== undefined
        ? [{ clause: 'username = ?', params: [input.username] }]
        : []),
      ...(input.preferences !== undefined
        ? [{ clause: 'preferences = ?', params: [JSON.stringify(input.preferences)] }]
        : []),
      ...(input.profilePicture !== undefined
        ? [{ clause: 'profile_picture = ?', params: [input.profilePicture] }]
        : []),
      ...(input.passwordHash !== undefined
        ? [{ clause: 'password_hash = ?', params: [input.passwordHash] }]
        : []),
      { clause: 'updated_at = ?', params: [input.updatedAt] },
    ];

    const setSql = assignments.map((item) => item.clause).join(', ');
    const params: readonly SQLInputValue[] = [
      ...assignments.flatMap((item) => item.params),
      userId,
    ];

    const result = db.prepare(`UPDATE users SET ${setSql} WHERE id = ?`).run(...params);
    if (Number(result.changes) === 0) {
      return null;
    }

    return findById(userId);
  };

  const softDeleteUser = (userId: number, updatedAt: string): boolean => {
    const result = db
      .prepare('UPDATE users SET active = 0, updated_at = ? WHERE id = ?')
      .run(updatedAt, userId);

    return Number(result.changes) > 0;
  };

  const listUsers = (filter: ListUsersFilter): ListUsersResult => {
    const where = buildListUsersWhere(filter);
    const offset = (filter.page - 1) * filter.limit;

    const countRow = db
      .prepare(`SELECT COUNT(*) AS total FROM users ${where.clause}`)
      .get(...where.params) as SqliteRow | undefined;

    const total = Number(countRow?.total ?? 0);

    const rows = db
      .prepare(
        `SELECT ${USER_SELECT_COLUMNS}
         FROM users
         ${where.clause}
         ORDER BY id ASC
         LIMIT ? OFFSET ?`,
      )
      .all(...where.params, filter.limit, offset) as readonly SqliteRow[];

    const items = Object.freeze(rows.map(mapUserRow));
    return Object.freeze({ items, total });
  };

  const adminUpdateUser = (userId: number, input: AdminUpdateUserRecord): UserEntity | null => {
    const assignments: readonly SqlClause[] = [
      ...(input.role !== undefined ? [{ clause: 'role = ?', params: [input.role] }] : []),
      ...(input.active !== undefined
        ? [{ clause: 'active = ?', params: [fromBool(input.active)] }]
        : []),
      { clause: 'updated_at = ?', params: [input.updatedAt] },
    ];

    const setSql = assignments.map((item) => item.clause).join(', ');
    const params: readonly SQLInputValue[] = [
      ...assignments.flatMap((item) => item.params),
      userId,
    ];

    const result = db.prepare(`UPDATE users SET ${setSql} WHERE id = ?`).run(...params);
    if (Number(result.changes) === 0) {
      return null;
    }

    return findById(userId);
  };

  const updateAdminCredentials = (
    userId: number,
    input: UpdateAdminCredentialsRecord,
  ): UserEntity | null => {
    const normalizedEmail = input.email.trim().toLowerCase();
    db.prepare(
      'UPDATE users SET email = ?, password_hash = ?, updated_at = ? WHERE id = ?',
    ).run(normalizedEmail, input.passwordHash, input.updatedAt, userId);

    return findById(userId);
  };

  const revokeAllUserRefreshTokens = (userId: number): number => {
    const result = db
      .prepare('UPDATE refresh_token SET revoked = 1 WHERE user_id = ? AND revoked = 0')
      .run(userId);

    return Number(result.changes);
  };

  return Object.freeze({
    findById,
    findByEmail,
    createUser,
    updateProfile,
    updateAdminCredentials,
    softDeleteUser,
    listUsers,
    adminUpdateUser,
    revokeAllUserRefreshTokens,
  });
};

export const createUserPlansRepository = (db: DatabaseSync): UserPlansRepository => {
  const findActivePlanByUserId = (userId: number, nowIso: string): UserPlanDto | null => {
    const row = db
      .prepare(
        `SELECT ${USER_PLAN_SELECT_COLUMNS}
         FROM user_plan up
         INNER JOIN plans p ON p.id = up.plan_id
         WHERE up.user_id = ? AND up.expires_at > ?
         ORDER BY up.expires_at DESC, up.id DESC
         LIMIT 1`,
      )
      .get(userId, nowIso) as SqliteRow | undefined;

    return row !== undefined ? mapUserPlanRow(row) : null;
  };

  const findActivePlanByUserIdAndPlanId = (
    userId: number,
    planId: number,
    nowIso: string,
  ): UserPlanDto | null => {
    const row = db
      .prepare(
        `SELECT ${USER_PLAN_SELECT_COLUMNS}
         FROM user_plan up
         INNER JOIN plans p ON p.id = up.plan_id
         WHERE up.user_id = ? AND up.plan_id = ? AND up.expires_at > ?
         ORDER BY up.expires_at DESC, up.id DESC
         LIMIT 1`,
      )
      .get(userId, planId, nowIso) as SqliteRow | undefined;

    return row !== undefined ? mapUserPlanRow(row) : null;
  };

  const findPlanExistsAndValue = (planId: number): PlanSummary | null => {
    const row = db
      .prepare('SELECT id, name, value FROM plans WHERE id = ?')
      .get(planId) as SqliteRow | undefined;

    if (row === undefined) {
      return null;
    }

    return Object.freeze({
      id: Number(row.id),
      name: String(row.name),
      value: Number(row.value),
    });
  };

  const expireActivePlansForUser = (userId: number, nowIso: string): number => {
    const result = db
      .prepare('UPDATE user_plan SET expires_at = ? WHERE user_id = ? AND expires_at > ?')
      .run(nowIso, userId, nowIso);

    return Number(result.changes);
  };

  const createUserPlan = (input: CreateUserPlanRecord): UserPlanDto => {
    const result = db
      .prepare(
        `INSERT INTO user_plan (user_id, plan_id, payment_value, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(input.userId, input.planId, input.paymentValue, input.createdAt, input.expiresAt);

    const insertedId = Number(result.lastInsertRowid);
    const row = db
      .prepare(
        `SELECT ${USER_PLAN_SELECT_COLUMNS}
         FROM user_plan up
         INNER JOIN plans p ON p.id = up.plan_id
         WHERE up.id = ?`,
      )
      .get(insertedId) as SqliteRow | undefined;

    if (row === undefined) {
      throw new Error('Failed to load newly created user_plan');
    }

    return mapUserPlanRow(row);
  };

  const hasActiveAccessToCourse = (userId: number, courseId: number, nowIso: string): boolean => {
    const row = db
      .prepare(
        `SELECT 1 AS has_access
         FROM user_plan up
         INNER JOIN plan_courses pc ON pc.plan_id = up.plan_id
         WHERE up.user_id = ? AND pc.course_id = ? AND up.expires_at > ?
         LIMIT 1`,
      )
      .get(userId, courseId, nowIso) as SqliteRow | undefined;

    return row !== undefined;
  };

  return Object.freeze({
    findActivePlanByUserId,
    findActivePlanByUserIdAndPlanId,
    findPlanExistsAndValue,
    expireActivePlansForUser,
    createUserPlan,
    hasActiveAccessToCourse,
  });
};

export interface UsersRepoRegistry extends RepositoryRegistry {
  readonly users: typeof createUsersRepository;
  readonly userPlans: typeof createUserPlansRepository;
}

export type UsersUnitOfWork = UnitOfWork<UsersRepoRegistry>;
