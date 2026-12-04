import type { SafeParseResult, SchemaType } from './types.js';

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
} from './types.js';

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
} from './primitives.js';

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
} from './combinators.js';

export const parse = <T>(schemaNode: SchemaType<T>, input: unknown): T =>
  schemaNode.parse(input);

export const safeParse = <T>(
  schemaNode: SchemaType<T>,
  input: unknown,
): SafeParseResult<T> => schemaNode.safeParse(input);
