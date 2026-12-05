import type { FieldErrorDetail } from '../../shared/errors.ts';
import {
  createSchemaNode,
  failureResult,
  fieldError,
  isPlainObject,
  joinIndexPath,
  joinPath,
  singleFailure,
  successResult,
} from './helpers.ts';
import type {
  ArrayOptions,
  Infer,
  ObjectSchema,
  SafeParseResult,
  SchemaObjectOutput,
  SchemaOptions,
  SchemaShape,
  SchemaType,
} from './types.ts';

interface FieldValidationOutcome {
  readonly entry: readonly [string, unknown] | undefined;
  readonly errors: readonly FieldErrorDetail[];
}

export const schema = <TShape extends SchemaShape>(
  shape: TShape,
  options?: SchemaOptions,
): ObjectSchema<TShape> => {
  const frozenShape = Object.freeze({ ...shape });
  const shapeEntries = Object.entries(frozenShape);
  const allowUnknown = options?.allowUnknown === true;

  const baseNode = createSchemaNode(
    'object',
    false,
    (input: unknown, path: string): SafeParseResult<SchemaObjectOutput<TShape>> => {
      if (input === undefined) {
        return singleFailure(path, 'required', 'Object is required');
      }
      if (!isPlainObject(input)) {
        return singleFailure(path, 'invalid_type', 'Expected object');
      }

      const unknownErrors: readonly FieldErrorDetail[] = allowUnknown
        ? []
        : Object.keys(input)
            .filter((key: string): boolean => !Object.hasOwn(frozenShape, key))
            .map(
              (key: string): FieldErrorDetail =>
                fieldError(joinPath(path, key), 'unknown_key', `Unknown field "${key}"`),
            );

      const outcomes = shapeEntries.map(
        ([key, fieldSchema]: readonly [string, SchemaType<unknown>]): FieldValidationOutcome => {
          const hasKey = Object.hasOwn(input, key);
          const rawValue: unknown = hasKey ? input[key] : undefined;

          if (fieldSchema.isOptional && (!hasKey || rawValue === undefined)) {
            return { entry: undefined, errors: [] };
          }

          const fieldPath = joinPath(path, key);
          const result = fieldSchema.validate(rawValue, fieldPath);
          if (!result.success) {
            return { entry: undefined, errors: result.errors };
          }

          if (fieldSchema.isOptional && result.data === undefined) {
            return { entry: undefined, errors: [] };
          }

          return { entry: [key, result.data], errors: [] };
        },
      );

      const fieldErrors = outcomes.flatMap(
        (outcome: FieldValidationOutcome): readonly FieldErrorDetail[] => outcome.errors,
      );
      const allErrors = [...fieldErrors, ...unknownErrors];

      if (allErrors.length > 0) {
        return failureResult(allErrors);
      }

      const validEntries = outcomes
        .map((outcome: FieldValidationOutcome): readonly [string, unknown] | undefined => outcome.entry)
        .filter(
          (entry: readonly [string, unknown] | undefined): entry is readonly [string, unknown] =>
            entry !== undefined,
        );

      return successResult(Object.freeze(Object.fromEntries(validEntries)) as SchemaObjectOutput<TShape>);
    },
  );

  return Object.freeze({
    ...baseNode,
    kind: 'object' as const,
    shape: frozenShape,
  });
};

export const arrayOf = <TItem extends SchemaType<unknown>>(
  itemSchema: TItem,
  options?: ArrayOptions<Infer<TItem>>,
): SchemaType<readonly Infer<TItem>[], false> =>
  createSchemaNode(
    'array',
    false,
    (input: unknown, path: string): SafeParseResult<readonly Infer<TItem>[]> => {
      if (input === undefined) {
        if (options?.default !== undefined) {
          return successResult(Object.freeze([...options.default]));
        }
        return singleFailure(path, 'required', 'Field is required');
      }

      if (!Array.isArray(input)) {
        return singleFailure(path, 'invalid_type', 'Expected array');
      }

      const lengthChecks: readonly (FieldErrorDetail | undefined)[] = [
        options?.minLength !== undefined && input.length < options.minLength
          ? fieldError(
              path,
              'too_small',
              `Array must contain at least ${options.minLength} item(s)`,
            )
          : undefined,
        options?.maxLength !== undefined && input.length > options.maxLength
          ? fieldError(
              path,
              'too_big',
              `Array must contain at most ${options.maxLength} item(s)`,
            )
          : undefined,
      ];

      const lengthErrors = lengthChecks.filter(
        (err: FieldErrorDetail | undefined): err is FieldErrorDetail => err !== undefined,
      );

      const itemResults = input.map(
        (item: unknown, index: number): SafeParseResult<Infer<TItem>> =>
          itemSchema.validate(item, joinIndexPath(path, index)) as SafeParseResult<Infer<TItem>>,
      );

      const itemErrors = itemResults.flatMap(
        (result: SafeParseResult<Infer<TItem>>): readonly FieldErrorDetail[] =>
          result.success ? [] : result.errors,
      );

      const allErrors = [...lengthErrors, ...itemErrors];
      if (allErrors.length > 0) {
        return failureResult(allErrors);
      }

      const values = itemResults.map((result: SafeParseResult<Infer<TItem>>): Infer<TItem> => {
        if (!result.success) {
          throw new Error('Unexpected failed item result');
        }
        return result.data;
      });

      return successResult(Object.freeze(values));
    },
  );

export const optional = <TInner extends SchemaType<unknown>>(
  innerSchema: TInner,
): SchemaType<Infer<TInner> | undefined, true> =>
  createSchemaNode(
    'optional',
    true,
    (input: unknown, path: string): SafeParseResult<Infer<TInner> | undefined> => {
      if (input === undefined) {
        return successResult(undefined);
      }
      return innerSchema.validate(input, path) as SafeParseResult<Infer<TInner> | undefined>;
    },
  );

export const nullable = <TInner extends SchemaType<unknown>>(
  innerSchema: TInner,
): SchemaType<Infer<TInner> | null, TInner['isOptional']> =>
  createSchemaNode(
    'nullable',
    innerSchema.isOptional,
    (input: unknown, path: string): SafeParseResult<Infer<TInner> | null> => {
      if (input === null) {
        return successResult(null);
      }
      return innerSchema.validate(input, path) as SafeParseResult<Infer<TInner> | null>;
    },
  );

export const withDefault = <TInner extends SchemaType<unknown>>(
  innerSchema: TInner,
  defaultValue: Exclude<Infer<TInner>, undefined>,
): SchemaType<Exclude<Infer<TInner>, undefined>, false> =>
  createSchemaNode(
    'default',
    false,
    (input: unknown, path: string): SafeParseResult<Exclude<Infer<TInner>, undefined>> => {
      if (input === undefined) {
        const frozenDefault =
          typeof defaultValue === 'object' && defaultValue !== null
            ? (Object.freeze(
                Array.isArray(defaultValue) ? [...defaultValue] : { ...defaultValue },
              ) as Exclude<Infer<TInner>, undefined>)
            : defaultValue;
        return successResult(frozenDefault);
      }
      return innerSchema.validate(input, path) as SafeParseResult<
        Exclude<Infer<TInner>, undefined>
      >;
    },
  );

export const recordOf = <TVal extends SchemaType<unknown>>(
  valueSchema: TVal,
): SchemaType<Readonly<Record<string, Infer<TVal>>>, false> =>
  createSchemaNode(
    'record',
    false,
    (input: unknown, path: string): SafeParseResult<Readonly<Record<string, Infer<TVal>>>> => {
      if (input === undefined) {
        return singleFailure(path, 'required', 'Field is required');
      }
      if (!isPlainObject(input)) {
        return singleFailure(path, 'invalid_type', 'Expected record object');
      }

      const entryResults = Object.entries(input).map(
        ([key, value]: readonly [string, unknown]): readonly [
          string,
          SafeParseResult<Infer<TVal>>,
        ] => [
          key,
          valueSchema.validate(value, joinPath(path, key)) as SafeParseResult<Infer<TVal>>,
        ],
      );

      const errors = entryResults.flatMap(
        ([, res]: readonly [string, SafeParseResult<Infer<TVal>>]): readonly FieldErrorDetail[] =>
          res.success ? [] : res.errors,
      );

      if (errors.length > 0) {
        return failureResult(errors);
      }

      const validatedEntries = entryResults.map(
        ([key, res]: readonly [string, SafeParseResult<Infer<TVal>>]): readonly [
          string,
          Infer<TVal>,
        ] => {
          if (!res.success) {
            throw new Error('Unexpected failed record entry result');
          }
          return [key, res.data];
        },
      );

      return successResult(Object.freeze(Object.fromEntries(validatedEntries)));
    },
  );

export const recordField = recordOf;

export const union = <const TSchemas extends readonly SchemaType<unknown>[]>(
  schemas: TSchemas,
): SchemaType<Infer<TSchemas[number]>, false> => {
  if (schemas.length === 0) {
    throw new Error('union requires at least one schema');
  }
  const members = Object.freeze([...schemas]);

  return createSchemaNode(
    'union',
    false,
    (input: unknown, path: string): SafeParseResult<Infer<TSchemas[number]>> => {
      const matched = members.reduce<SafeParseResult<Infer<TSchemas[number]>> | undefined>(
        (acc: SafeParseResult<Infer<TSchemas[number]>> | undefined, member: SchemaType<unknown>) => {
          if (acc !== undefined) {
            return acc;
          }
          const result = member.validate(input, path);
          return result.success
            ? (result as SafeParseResult<Infer<TSchemas[number]>>)
            : undefined;
        },
        undefined,
      );

      if (matched !== undefined) {
        return matched;
      }

      return singleFailure(path, 'invalid_union', 'Value does not match any allowed union type');
    },
  );
};

export const discriminatedUnion = <const TSchemas extends readonly ObjectSchema<SchemaShape>[]>(
  discriminator: string,
  schemas: TSchemas,
): SchemaType<Infer<TSchemas[number]>, false> => {
  if (schemas.length === 0) {
    throw new Error('discriminatedUnion requires at least one object schema');
  }
  const branches = Object.freeze([...schemas]);

  return createSchemaNode(
    'discriminated_union',
    false,
    (input: unknown, path: string): SafeParseResult<Infer<TSchemas[number]>> => {
      if (input === undefined) {
        return singleFailure(path, 'required', 'Object is required');
      }
      if (!isPlainObject(input)) {
        return singleFailure(path, 'invalid_type', 'Expected object');
      }

      const rawDiscriminator: unknown = Object.hasOwn(input, discriminator)
        ? input[discriminator]
        : undefined;
      const discriminatorPath = joinPath(path, discriminator);

      const matchingBranch = branches.find((branch: ObjectSchema<SchemaShape>): boolean => {
        const discSchema = branch.shape[discriminator];
        if (discSchema === undefined) {
          return false;
        }
        return discSchema.validate(rawDiscriminator, discriminatorPath).success;
      });

      if (matchingBranch === undefined) {
        return singleFailure(
          discriminatorPath,
          'invalid_union_discriminator',
          `Invalid discriminator value for "${discriminator}"`,
        );
      }

      return matchingBranch.validate(input, path) as SafeParseResult<Infer<TSchemas[number]>>;
    },
  );
};

export const refine = <T, TOpt extends boolean = false>(
  innerSchema: SchemaType<T, TOpt>,
  predicate: (val: T) => boolean,
  message: string,
  code = 'custom_validation',
): SchemaType<T, TOpt> =>
  createSchemaNode(
    'refined',
    innerSchema.isOptional,
    (input: unknown, path: string): SafeParseResult<T> => {
      const innerResult = innerSchema.validate(input, path);
      if (!innerResult.success) {
        return innerResult;
      }
      if (!predicate(innerResult.data)) {
        return singleFailure(path, code, message);
      }
      return innerResult;
    },
  );
