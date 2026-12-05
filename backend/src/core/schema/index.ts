import type { SafeParseResult, SchemaType } from './types.ts';

export type {
  ArrayOptions,
  BooleanFieldOptions,
  EnumFieldOptions,
  Infer,
  JsonFieldOptions,
  JsonPrimitive,
  JsonValue,
  NumberFieldOptions,
  ObjectSchema,
  OptionalKeys,
  RequiredKeys,
  SafeParseFailure,
  SafeParseResult,
  SafeParseSuccess,
  SchemaKind,
  SchemaObjectOutput,
  SchemaOptions,
  SchemaShape,
  SchemaType,
  StringFieldOptions,
} from './types.ts';

export {
  booleanField,
  enumField,
  enumOf,
  field,
  jsonField,
  literal,
  literalField,
  numberField,
  stringField,
} from './primitives.ts';

export {
  arrayOf,
  discriminatedUnion,
  nullable,
  optional,
  recordField,
  recordOf,
  refine,
  schema,
  union,
  withDefault,
} from './combinators.ts';

export const parse = <T>(schemaNode: SchemaType<T>, input: unknown): T =>
  schemaNode.parse(input);

export const safeParse = <T>(
  schemaNode: SchemaType<T>,
  input: unknown,
): SafeParseResult<T> => schemaNode.safeParse(input);
