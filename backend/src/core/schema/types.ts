import type { FieldErrorDetail } from '../../shared/errors.js';

export type SchemaKind =
  | 'string'
  | 'number'
  | 'boolean'
  | 'literal'
  | 'enum'
  | 'json'
  | 'object'
  | 'array'
  | 'record'
  | 'optional'
  | 'nullable'
  | 'default'
  | 'union'
  | 'discriminated_union'
  | 'refined';

export interface SafeParseSuccess<T> {
  readonly success: true;
  readonly data: T;
}

export interface SafeParseFailure {
  readonly success: false;
  readonly errors: readonly FieldErrorDetail[];
}

export type SafeParseResult<T> = SafeParseSuccess<T> | SafeParseFailure;

export interface SchemaType<TOutput, TOptional extends boolean = boolean> {
  readonly kind: SchemaKind;
  readonly isOptional: TOptional;
  readonly validate: (input: unknown, path: string) => SafeParseResult<TOutput>;
  readonly parse: (input: unknown) => TOutput;
  readonly safeParse: (input: unknown) => SafeParseResult<TOutput>;
}

export type Infer<TSchema extends SchemaType<unknown>> =
  TSchema extends SchemaType<infer TOutput> ? TOutput : never;

export type SchemaShape = Readonly<Record<string, SchemaType<unknown>>>;

export type OptionalKeys<TShape extends SchemaShape> = {
  readonly [K in keyof TShape]: TShape[K]['isOptional'] extends true ? K : never;
}[keyof TShape];

export type RequiredKeys<TShape extends SchemaShape> = {
  readonly [K in keyof TShape]: TShape[K]['isOptional'] extends true ? never : K;
}[keyof TShape];

export type SchemaObjectOutput<TShape extends SchemaShape> =
  readonly [OptionalKeys<TShape>] extends readonly [never]
    ? { readonly [K in RequiredKeys<TShape>]: Infer<TShape[K]> }
    : readonly [RequiredKeys<TShape>] extends readonly [never]
      ? { readonly [K in OptionalKeys<TShape>]?: Exclude<Infer<TShape[K]>, undefined> }
      : { readonly [K in RequiredKeys<TShape>]: Infer<TShape[K]> } & {
          readonly [K in OptionalKeys<TShape>]?: Exclude<Infer<TShape[K]>, undefined>;
        };

export interface ObjectSchema<TShape extends SchemaShape>
  extends SchemaType<SchemaObjectOutput<TShape>, false> {
  readonly kind: 'object';
  readonly shape: TShape;
}

export type JsonPrimitive = string | number | boolean | null;

export type JsonValue =
  | JsonPrimitive
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export interface StringFieldOptions {
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly email?: boolean;
  readonly pattern?: RegExp;
  readonly regex?: RegExp;
  readonly trim?: boolean;
  readonly nonEmpty?: boolean;
  readonly default?: string;
}

export interface NumberFieldOptions {
  readonly min?: number;
  readonly max?: number;
  readonly int?: boolean;
  readonly positive?: boolean;
  readonly coerce?: boolean;
  readonly default?: number;
}

export interface BooleanFieldOptions {
  readonly coerce?: boolean;
  readonly default?: boolean;
}

export interface EnumFieldOptions<TVal extends string> {
  readonly default?: TVal;
}

export interface JsonFieldOptions {
  readonly coerce?: boolean;
  readonly default?: JsonValue;
}

export interface ArrayOptions<TItem> {
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly default?: readonly TItem[];
}

export interface SchemaOptions {
  readonly allowUnknown?: boolean;
}
