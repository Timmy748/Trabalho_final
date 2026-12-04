import { validationError, type FieldErrorDetail } from '../../shared/errors.js';
import type {
  JsonValue,
  SafeParseFailure,
  SafeParseResult,
  SafeParseSuccess,
  SchemaKind,
  SchemaType,
} from './types.js';

export const successResult = <T>(data: T): SafeParseSuccess<T> =>
  Object.freeze({
    success: true,
    data,
  });

export const failureResult = (errors: readonly FieldErrorDetail[]): SafeParseFailure =>
  Object.freeze({
    success: false,
    errors: Object.freeze([...errors]),
  });

export const fieldError = (path: string, code: string, message: string): FieldErrorDetail =>
  Object.freeze({
    path,
    code,
    message,
  });

export const singleFailure = (path: string, code: string, message: string): SafeParseFailure =>
  failureResult([fieldError(path, code, message)]);

export const joinPath = (base: string, key: string): string =>
  base.length === 0 ? key : `${base}.${key}`;

export const joinIndexPath = (base: string, index: number): string => `${base}[${index}]`;

export const isPlainObject = (value: unknown): value is Readonly<Record<string, unknown>> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

export const createSchemaNode = <TOutput, TOptional extends boolean>(
  kind: SchemaKind,
  isOptional: TOptional,
  validate: (input: unknown, path: string) => SafeParseResult<TOutput>,
): SchemaType<TOutput, TOptional> => {
  const safeParse = (input: unknown): SafeParseResult<TOutput> => validate(input, '');
  const parse = (input: unknown): TOutput => {
    const result = safeParse(input);
    if (!result.success) {
      // AppError is intentionally a frozen plain object rather than an Error subclass (no classes).
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw validationError('Validation failed', result.errors);
    }
    return result.data;
  };

  return Object.freeze({
    kind,
    isOptional,
    validate,
    parse,
    safeParse,
  });
};

export const toSafeRegExp = (pattern: RegExp): RegExp =>
  pattern.global || pattern.sticky
    ? new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, ''))
    : pattern;

export const freezeJsonValue = (value: JsonValue): JsonValue => {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return Object.freeze(value.map((item: JsonValue): JsonValue => freezeJsonValue(item)));
  }
  return Object.freeze(
    Object.fromEntries(
      Object.entries(value as Readonly<Record<string, JsonValue>>).map(
        ([key, item]: readonly [string, JsonValue]): readonly [string, JsonValue] => [
          key,
          freezeJsonValue(item),
        ],
      ),
    ),
  );
};
