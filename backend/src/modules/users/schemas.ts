import {
  booleanField,
  enumOf,
  jsonField,
  nullable,
  numberField,
  optional,
  recordOf,
  refine,
  schema,
  stringField,
} from '../../core/schema/index.ts';

const ISO_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

const isValidIsoTimestamp = (value: string): boolean =>
  ISO_TIMESTAMP_PATTERN.test(value) && Number.isFinite(Date.parse(value));

export const userIdParamSchema = schema({
  user_id: numberField({ coerce: true, int: true, positive: true }),
});

export const updateMeBodySchema = schema({
  username: optional(stringField({ trim: true, nonEmpty: true, maxLength: 100 })),
  preferences: optional(recordOf(jsonField())),
  profile_picture: optional(
    nullable(stringField({ trim: true, nonEmpty: true, maxLength: 2_000_000 })),
  ),
  password: optional(stringField({ minLength: 8, maxLength: 128 })),
  current_password: optional(stringField({ minLength: 1, maxLength: 128 })),
});

export const listUsersQuerySchema = schema({
  page: numberField({ coerce: true, int: true, positive: true, default: 1 }),
  limit: numberField({ coerce: true, int: true, positive: true, max: 100, default: 20 }),
  role: optional(enumOf(['student', 'admin'])),
  active: optional(booleanField({ coerce: true })),
  search: optional(stringField({ trim: true, maxLength: 100 })),
});

export const adminUpdateUserBodySchema = refine(
  schema({
    role: optional(enumOf(['student', 'admin'])),
    active: optional(booleanField()),
  }),
  (value): boolean => value.role !== undefined || value.active !== undefined,
  'At least one of role or active must be provided',
  'empty_update',
);

export const assignUserPlanBodySchema = schema({
  plan_id: numberField({ int: true, positive: true }),
  payment_value: numberField({ min: 0 }),
  duration_days: numberField({ int: true, positive: true, default: 30 }),
  expires_at: optional(
    refine(
      stringField({ trim: true, nonEmpty: true }),
      isValidIsoTimestamp,
      'Expected a valid ISO-8601 datetime string with timezone offset',
      'invalid_iso_timestamp',
    ),
  ),
});
