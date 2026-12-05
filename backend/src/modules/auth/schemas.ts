import { optional, schema, stringField, withDefault, type Infer } from '../../core/schema/index.ts';

export const registerBodySchema = schema({
  email: stringField({ trim: true, email: true, maxLength: 255 }),
  username: stringField({ trim: true, nonEmpty: true, minLength: 2, maxLength: 64 }),
  password: stringField({ minLength: 8, maxLength: 128 }),
});

export const loginBodySchema = schema({
  email: stringField({ trim: true, email: true, maxLength: 255 }),
  password: stringField({ nonEmpty: true, maxLength: 128 }),
});

const refreshObjectSchema = schema({
  refresh_token: optional(stringField({ trim: true, nonEmpty: true })),
});

export const refreshBodySchema = withDefault(refreshObjectSchema, Object.freeze({}));

export type RegisterBody = Infer<typeof registerBodySchema>;
export type LoginBody = Infer<typeof loginBodySchema>;
export type RefreshBody = Infer<typeof refreshBodySchema>;
