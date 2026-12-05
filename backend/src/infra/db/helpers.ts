const SQLITE_CONSTRAINT_FOREIGNKEY = 787;
const SQLITE_CONSTRAINT_PRIMARYKEY = 1555;
const SQLITE_CONSTRAINT_UNIQUE = 2067;

const readSqliteErrorFields = (
  err: unknown,
): { readonly errcode: unknown; readonly message: unknown } | null => {
  if (typeof err !== 'object' || err === null) {
    return null;
  }
  const record = err as Readonly<Record<string, unknown>>;
  return {
    errcode: record.errcode,
    message: record.message,
  };
};

export const toBool = (value: number): boolean => value !== 0;

export const fromBool = (value: boolean): 0 | 1 => (value ? 1 : 0);

export const parseJsonColumn = <T>(raw: string | null | undefined, fallback: T): T => {
  if (raw === null || raw === undefined || raw.trim() === '') {
    return fallback;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

export const isSqliteUniqueConstraintError = (err: unknown): boolean => {
  const fields = readSqliteErrorFields(err);
  if (fields === null) {
    return false;
  }
  if (
    fields.errcode === SQLITE_CONSTRAINT_UNIQUE ||
    fields.errcode === SQLITE_CONSTRAINT_PRIMARYKEY
  ) {
    return true;
  }
  return typeof fields.message === 'string' && fields.message.includes('UNIQUE constraint failed');
};

export const isSqliteForeignKeyError = (err: unknown): boolean => {
  const fields = readSqliteErrorFields(err);
  if (fields === null) {
    return false;
  }
  if (fields.errcode === SQLITE_CONSTRAINT_FOREIGNKEY) {
    return true;
  }
  return (
    typeof fields.message === 'string' && fields.message.includes('FOREIGN KEY constraint failed')
  );
};

export const toPositiveInt = (raw: string, fieldName = 'id'): number => {
  if (!/^\d+$/.test(raw)) {
    throw new Error(`Invalid ${fieldName}: expected a positive integer, got "${raw}"`);
  }

  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${fieldName}: expected a positive integer, got "${raw}"`);
  }

  return parsed;
};
