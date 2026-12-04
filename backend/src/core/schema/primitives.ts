import type { FieldErrorDetail } from '../../shared/errors.js';
import {
  createSchemaNode,
  failureResult,
  fieldError,
  freezeJsonValue,
  isPlainObject,
  singleFailure,
  successResult,
  toSafeRegExp,
} from './helpers.js';
import type {
  BooleanFieldOptions,
  EnumFieldOptions,
  JsonFieldOptions,
  JsonValue,
  NumberFieldOptions,
  SafeParseResult,
  SchemaType,
  StringFieldOptions,
} from './types.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const validateJsonStructure = (
  value: unknown,
  path: string,
): SafeParseResult<JsonValue> => {
  if (value === null) {
    return successResult(null);
  }
  if (typeof value === 'string' || typeof value === 'boolean') {
    return successResult(value);
  }
  if (typeof value === 'number') {
    return Number.isFinite(value)
      ? successResult(value)
      : singleFailure(path, 'invalid_json', 'JSON numbers must be finite');
  }
  if (Array.isArray(value)) {
    const itemResults = value.map(
      (item: unknown, index: number): SafeParseResult<JsonValue> =>
        validateJsonStructure(item, `${path}[${index}]`),
    );
    const errors = itemResults.flatMap((res: SafeParseResult<JsonValue>): readonly FieldErrorDetail[] =>
      res.success ? [] : res.errors,
    );
    if (errors.length > 0) {
      return failureResult(errors);
    }
    const items = itemResults.map((res: SafeParseResult<JsonValue>): JsonValue =>
      res.success ? res.data : null,
    );
    return successResult(Object.freeze(items));
  }
  if (isPlainObject(value)) {
    const entries = Object.entries(value);
    const entryResults = entries.map(
      ([key, val]: readonly [string, unknown]): readonly [string, SafeParseResult<JsonValue>] => [
        key,
        validateJsonStructure(val, path.length === 0 ? key : `${path}.${key}`),
      ],
    );
    const errors = entryResults.flatMap(
      ([, res]: readonly [string, SafeParseResult<JsonValue>]): readonly FieldErrorDetail[] =>
        res.success ? [] : res.errors,
    );
    if (errors.length > 0) {
      return failureResult(errors);
    }
    const obj = Object.freeze(
      Object.fromEntries(
        entryResults.map(
          ([key, res]: readonly [string, SafeParseResult<JsonValue>]): readonly [
            string,
            JsonValue,
          ] => [key, res.success ? res.data : null],
        ),
      ),
    );
    return successResult(obj);
  }
  return singleFailure(path, 'invalid_json', 'Value is not valid JSON');
};

export const stringField = (options?: StringFieldOptions): SchemaType<string, false> =>
  createSchemaNode('string', false, (input: unknown, path: string): SafeParseResult<string> => {
    if (input === undefined) {
      if (options?.default !== undefined) {
        return successResult(options.default);
      }
      return singleFailure(path, 'required', 'Field is required');
    }

    if (typeof input !== 'string') {
      return singleFailure(path, 'invalid_type', 'Expected string');
    }

    const value = options?.trim === true ? input.trim() : input;
    const activePattern = options?.pattern ?? options?.regex;

    const checks: readonly (FieldErrorDetail | undefined)[] = [
      options?.nonEmpty === true && value.length === 0
        ? fieldError(path, 'non_empty', 'String must not be empty')
        : undefined,
      options?.minLength !== undefined && value.length < options.minLength
        ? fieldError(
            path,
            'too_small',
            `String must have at least ${options.minLength} characters`,
          )
        : undefined,
      options?.maxLength !== undefined && value.length > options.maxLength
        ? fieldError(
            path,
            'too_big',
            `String must have at most ${options.maxLength} characters`,
          )
        : undefined,
      options?.email === true && !EMAIL_REGEX.test(value)
        ? fieldError(path, 'invalid_email', 'Invalid email format')
        : undefined,
      activePattern !== undefined && !toSafeRegExp(activePattern).test(value)
        ? fieldError(path, 'invalid_pattern', 'String does not match required pattern')
        : undefined,
    ];

    const errors = checks.filter(
      (item: FieldErrorDetail | undefined): item is FieldErrorDetail => item !== undefined,
    );

    if (errors.length > 0) {
      return failureResult(errors);
    }

    return successResult(value);
  });

export const numberField = (options?: NumberFieldOptions): SchemaType<number, false> =>
  createSchemaNode('number', false, (input: unknown, path: string): SafeParseResult<number> => {
    if (input === undefined) {
      if (options?.default !== undefined) {
        return successResult(options.default);
      }
      return singleFailure(path, 'required', 'Field is required');
    }

    const resolved: SafeParseResult<number> = ((): SafeParseResult<number> => {
      if (typeof input === 'number') {
        return Number.isFinite(input)
          ? successResult(input)
          : singleFailure(path, 'invalid_type', 'Expected finite number');
      }
      if (options?.coerce === true && typeof input === 'string') {
        const trimmed = input.trim();
        if (trimmed.length === 0) {
          return singleFailure(path, 'invalid_type', 'Expected number');
        }
        const parsed = Number(trimmed);
        return Number.isFinite(parsed)
          ? successResult(parsed)
          : singleFailure(path, 'invalid_type', 'Expected number');
      }
      return singleFailure(path, 'invalid_type', 'Expected number');
    })();

    if (!resolved.success) {
      return resolved;
    }

    const value = resolved.data;
    const checks: readonly (FieldErrorDetail | undefined)[] = [
      options?.int === true && !Number.isInteger(value)
        ? fieldError(path, 'not_integer', 'Expected integer')
        : undefined,
      options?.positive === true && value <= 0
        ? fieldError(path, 'not_positive', 'Expected positive number')
        : undefined,
      options?.min !== undefined && value < options.min
        ? fieldError(path, 'too_small', `Number must be >= ${options.min}`)
        : undefined,
      options?.max !== undefined && value > options.max
        ? fieldError(path, 'too_big', `Number must be <= ${options.max}`)
        : undefined,
    ];

    const errors = checks.filter(
      (item: FieldErrorDetail | undefined): item is FieldErrorDetail => item !== undefined,
    );

    if (errors.length > 0) {
      return failureResult(errors);
    }

    return successResult(value);
  });

export const booleanField = (options?: BooleanFieldOptions): SchemaType<boolean, false> =>
  createSchemaNode('boolean', false, (input: unknown, path: string): SafeParseResult<boolean> => {
    if (input === undefined) {
      if (options?.default !== undefined) {
        return successResult(options.default);
      }
      return singleFailure(path, 'required', 'Field is required');
    }

    if (typeof input === 'boolean') {
      return successResult(input);
    }

    if (options?.coerce === true && typeof input === 'string') {
      if (input === 'true' || input === '1') {
        return successResult(true);
      }
      if (input === 'false' || input === '0') {
        return successResult(false);
      }
    }

    return singleFailure(path, 'invalid_type', 'Expected boolean');
  });

export function field(
  constructor: StringConstructor | 'string',
  options?: StringFieldOptions,
): SchemaType<string, false>;
export function field(
  constructor: NumberConstructor | 'number',
  options?: NumberFieldOptions,
): SchemaType<number, false>;
export function field(
  constructor: BooleanConstructor | 'boolean',
  options?: BooleanFieldOptions,
): SchemaType<boolean, false>;
export function field(
  constructor:
    | StringConstructor
    | NumberConstructor
    | BooleanConstructor
    | 'string'
    | 'number'
    | 'boolean',
  options?: StringFieldOptions | NumberFieldOptions | BooleanFieldOptions,
): SchemaType<string, false> | SchemaType<number, false> | SchemaType<boolean, false> {
  if (constructor === String || constructor === 'string') {
    return stringField(options as StringFieldOptions | undefined);
  }
  if (constructor === Number || constructor === 'number') {
    return numberField(options as NumberFieldOptions | undefined);
  }
  return booleanField(options as BooleanFieldOptions | undefined);
}

export const literal = <TVal extends string | number | boolean>(
  value: TVal,
): SchemaType<TVal, false> =>
  createSchemaNode('literal', false, (input: unknown, path: string): SafeParseResult<TVal> => {
    if (input === undefined) {
      return singleFailure(path, 'required', 'Field is required');
    }
    if (input !== value) {
      return singleFailure(
        path,
        'invalid_literal',
        `Expected literal value ${String(value)}`,
      );
    }
    return successResult(value);
  });

export const literalField = literal;

export const enumOf = <const TValues extends readonly string[]>(
  values: TValues,
  options?: EnumFieldOptions<TValues[number]>,
): SchemaType<TValues[number], false> => {
  if (values.length === 0) {
    throw new Error('enumOf requires at least one allowed value');
  }
  const allowedValues = Object.freeze([...values]);

  return createSchemaNode(
    'enum',
    false,
    (input: unknown, path: string): SafeParseResult<TValues[number]> => {
      if (input === undefined) {
        if (options?.default !== undefined) {
          return successResult(options.default);
        }
        return singleFailure(path, 'required', 'Field is required');
      }
      if (typeof input !== 'string') {
        return singleFailure(path, 'invalid_type', 'Expected string enum value');
      }
      if (!allowedValues.includes(input)) {
        return singleFailure(
          path,
          'invalid_enum',
          `Expected one of: ${allowedValues.join(', ')}`,
        );
      }
      return successResult(input as TValues[number]);
    },
  );
};

export const enumField = enumOf;

const isSchemaType = (value: unknown): value is SchemaType<unknown> =>
  typeof value === 'object' &&
  value !== null &&
  'validate' in value &&
  typeof (value as { readonly validate?: unknown }).validate === 'function';

export function jsonField(options?: JsonFieldOptions): SchemaType<JsonValue, false>;
export function jsonField<T>(
  innerSchema: SchemaType<T>,
  options?: { readonly coerce?: boolean },
): SchemaType<T, false>;
export function jsonField<T>(
  arg1?: JsonFieldOptions | SchemaType<T>,
  arg2?: { readonly coerce?: boolean },
): SchemaType<JsonValue, false> | SchemaType<T, false> {
  if (isSchemaType(arg1)) {
    const innerSchema = arg1;
    const coerce = arg2?.coerce === true;

    return createSchemaNode('json', false, (input: unknown, path: string): SafeParseResult<T> => {
      if (input === undefined) {
        return innerSchema.validate(undefined, path);
      }
      if (coerce && typeof input === 'string') {
        try {
          const parsed: unknown = JSON.parse(input);
          return innerSchema.validate(parsed, path);
        } catch {
          return singleFailure(path, 'invalid_json', 'Invalid JSON string');
        }
      }
      return innerSchema.validate(input, path);
    });
  }

  const options = arg1;
  return createSchemaNode(
    'json',
    false,
    (input: unknown, path: string): SafeParseResult<JsonValue> => {
      if (input === undefined) {
        if (options?.default !== undefined) {
          return successResult(freezeJsonValue(options.default));
        }
        return singleFailure(path, 'required', 'Field is required');
      }
      if (options?.coerce === true && typeof input === 'string') {
        try {
          const parsed: unknown = JSON.parse(input);
          return validateJsonStructure(parsed, path);
        } catch {
          return singleFailure(path, 'invalid_json', 'Invalid JSON string');
        }
      }
      return validateJsonStructure(input, path);
    },
  );
}
