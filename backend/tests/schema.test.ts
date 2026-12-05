import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  arrayOf,
  booleanField,
  discriminatedUnion,
  enumField,
  enumOf,
  field,
  jsonField,
  literal,
  literalField,
  nullable,
  numberField,
  optional,
  parse,
  recordField,
  recordOf,
  refine,
  safeParse,
  schema,
  stringField,
  union,
  withDefault,
  type Infer,
} from '../src/core/schema/index.ts';
import { isAppError } from '../src/shared/errors.ts';

type Expect<T extends true> = T;
type Equal<A, B> =
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

describe('functional schema validator & parser', () => {
  it('validates string fields with trim, nonEmpty, minLength, maxLength, email, pattern, and default', () => {
    const emailSchema = field(String, { trim: true, email: true, maxLength: 64 });
    assert.equal(emailSchema.parse('  alice@example.com  '), 'alice@example.com');

    const failEmail = emailSchema.safeParse('not-an-email');
    assert.equal(failEmail.success, false);
    assert.equal(failEmail.errors[0]?.code, 'invalid_email');

    const slugSchema = stringField({
      trim: true,
      nonEmpty: true,
      minLength: 3,
      maxLength: 20,
      pattern: /^[a-z0-9-]+$/g,
    });
    // Call twice to ensure global regex flag does not leak state
    assert.equal(slugSchema.parse('  node-ts-1  '), 'node-ts-1');
    assert.equal(slugSchema.parse('node-ts-2'), 'node-ts-2');

    const emptyFail = slugSchema.safeParse('   ');
    assert.equal(emptyFail.success, false);
    assert.ok(emptyFail.errors.some((e) => e.code === 'non_empty'));
    assert.ok(emptyFail.errors.some((e) => e.code === 'too_small'));

    const defaulted = field(String, { default: 'guest' });
    assert.equal(defaulted.parse(undefined), 'guest');
    assert.equal(field('string', { minLength: 2 }).parse('ok'), 'ok');
  });

  it('validates number fields with min, max, int, positive, coerce, and default', () => {
    const idSchema = field(Number, { coerce: true, int: true, positive: true });
    assert.equal(idSchema.parse('42'), 42);
    assert.equal(idSchema.parse(7), 7);

    assert.equal(idSchema.safeParse('').success, false);
    assert.equal(idSchema.safeParse('   ').success, false);
    assert.equal(idSchema.safeParse('3.14').success, false);
    assert.equal(idSchema.safeParse('0').success, false);
    assert.equal(idSchema.safeParse('-5').success, false);
    assert.equal(idSchema.safeParse(Number.NaN).success, false);
    assert.equal(idSchema.safeParse(Number.POSITIVE_INFINITY).success, false);

    const bounded = numberField({ min: 10, max: 20, default: 15 });
    assert.equal(bounded.parse(undefined), 15);
    assert.equal(bounded.parse(10), 10);
    assert.equal(bounded.parse(20), 20);
    assert.equal(bounded.safeParse(9).success, false);
    assert.equal(bounded.safeParse(21).success, false);
    assert.equal(field('number', { min: 1 }).parse(2), 2);
  });

  it('validates boolean fields with coercion and default', () => {
    const boolSchema = field(Boolean, { coerce: true });
    assert.equal(boolSchema.parse(true), true);
    assert.equal(boolSchema.parse(false), false);
    assert.equal(boolSchema.parse('true'), true);
    assert.equal(boolSchema.parse('1'), true);
    assert.equal(boolSchema.parse('false'), false);
    assert.equal(boolSchema.parse('0'), false);

    assert.equal(boolSchema.safeParse('yes').success, false);
    assert.equal(boolSchema.safeParse(1).success, false);

    const strictBool = booleanField({ default: false });
    assert.equal(strictBool.parse(undefined), false);
    assert.equal(strictBool.safeParse('true').success, false);
    assert.equal(field('boolean').parse(true), true);
  });

  it('validates nested objects, optional keys, nullable, withDefault, and exactOptionalPropertyTypes key omission', () => {
    const ProfileSchema = schema({
      username: field(String, { trim: true, minLength: 3 }),
      bio: optional(field(String, { maxLength: 200 })),
      avatar: optional(nullable(field(String))),
      role: withDefault(enumOf(['student', 'admin']), 'student'),
      newsletter: withDefault(optional(field(Boolean, { coerce: true })), false),
    });

    type Profile = Infer<typeof ProfileSchema>;
    const _checkProfileType: Expect<
      Equal<
        Profile,
        {
          readonly username: string;
          readonly role: 'student' | 'admin';
          readonly newsletter: boolean;
        } & {
          readonly bio?: string;
          readonly avatar?: string | null;
        }
      >
    > = true;
    assert.equal(_checkProfileType, true);

    // @ts-expect-error exactOptionalPropertyTypes forbids explicit undefined for optional bio
    const _invalidUndefinedBio: Profile = { username: 'alice', role: 'student', newsletter: false, bio: undefined };

    const minimal = ProfileSchema.parse({ username: '  alice  ' });
    assert.equal(minimal.username, 'alice');
    assert.equal(minimal.role, 'student');
    assert.equal(minimal.newsletter, false);
    assert.equal(Object.hasOwn(minimal, 'bio'), false);
    assert.equal(Object.hasOwn(minimal, 'avatar'), false);
    assert.equal(Object.isFrozen(minimal), true);

    const withUndefined = ProfileSchema.parse({
      username: 'bob',
      bio: undefined,
      avatar: null,
      newsletter: 'true',
    });
    assert.equal(Object.hasOwn(withUndefined, 'bio'), false);
    assert.equal(Object.hasOwn(withUndefined, 'avatar'), true);
    assert.equal(withUndefined.avatar, null);
    assert.equal(withUndefined.newsletter, true);

    // Unknown keys rejected by default, allowed when allowUnknown: true
    const unknownRejected = ProfileSchema.safeParse({ username: 'carol', extra: 123 });
    assert.equal(unknownRejected.success, false);
    const unknownErr = unknownRejected.errors[0];
    assert.ok(unknownErr !== undefined);
    assert.equal(unknownErr.path, 'extra');
    assert.equal(unknownErr.code, 'unknown_key');

    const PermissiveSchema = schema({ name: field(String) }, { allowUnknown: true });
    const permissiveResult = PermissiveSchema.parse({ name: 'dan', extra: 999 });
    assert.deepEqual(permissiveResult, { name: 'dan' });
    assert.equal(Object.hasOwn(permissiveResult, 'extra'), false);
  });

  it('validates arrayOf, enumOf, literal, recordOf, union, discriminatedUnion, jsonField, and refine', () => {
    const tagsSchema = arrayOf(field(String, { trim: true, nonEmpty: true }), {
      minLength: 1,
      maxLength: 3,
    });
    const parsedTags = tagsSchema.parse(['  ts ', 'node']);
    assert.deepEqual(parsedTags, ['ts', 'node']);
    assert.equal(Object.isFrozen(parsedTags), true);
    assert.equal(tagsSchema.safeParse([]).success, false);
    assert.equal(tagsSchema.safeParse(['a', 'b', 'c', 'd']).success, false);

    const defaultedArray = arrayOf(field(Number), { default: [1, 2] });
    assert.deepEqual(defaultedArray.parse(undefined), [1, 2]);
    assert.equal(Object.isFrozen(defaultedArray.parse(undefined)), true);

    const roleEnum = enumField(['admin', 'student']);
    assert.equal(roleEnum.parse('admin'), 'admin');
    assert.equal(roleEnum.safeParse('guest').success, false);

    const verLiteral = literalField(2);
    assert.equal(verLiteral.parse(2), 2);
    assert.equal(verLiteral.safeParse(3).success, false);

    const scoresSchema = recordOf(field(Number, { min: 0, max: 100 }));
    const scores = scoresSchema.parse({ math: 95, cs: 100 });
    assert.deepEqual(scores, { math: 95, cs: 100 });
    assert.equal(Object.isFrozen(scores), true);
    assert.equal(recordField(field(String)).parse({ a: 'b' }).a, 'b');

    const idOrSlug = union([field(Number, { int: true, positive: true }), field(String, { nonEmpty: true })]);
    assert.equal(idOrSlug.parse(12), 12);
    assert.equal(idOrSlug.parse('intro-ts'), 'intro-ts');
    assert.equal(idOrSlug.safeParse(false).success, false);

    const blockSchema = discriminatedUnion('type', [
      schema({ type: literal('text'), body: field(String, { nonEmpty: true }) }),
      schema({ type: literal('quote'), cite: field(String), body: field(String) }),
    ]);
    const blocks = arrayOf(blockSchema).parse([
      { type: 'text', body: 'Hello' },
      { type: 'quote', cite: 'Ada', body: 'Code' },
    ]);
    assert.equal(blocks.length, 2);
    assert.equal(blocks[0]?.type, 'text');

    const badBlock = arrayOf(blockSchema).safeParse([
      { type: 'quote', cite: 'Ada', body: 123 },
    ]);
    assert.equal(badBlock.success, false);
    assert.equal(badBlock.errors[0]?.path, '[0].body');

    const prefsSchema = jsonField({ coerce: true, default: { theme: 'light' } });
    const parsedPrefs = prefsSchema.parse('{"theme":"dark","items":[1,2]}');
    assert.deepEqual(parsedPrefs, { theme: 'dark', items: [1, 2] });
    assert.equal(Object.isFrozen(parsedPrefs), true);
    assert.equal(prefsSchema.safeParse('{bad-json').success, false);

    const typedJson = jsonField(schema({ count: field(Number, { int: true }) }), { coerce: true });
    assert.deepEqual(typedJson.parse('{"count":5}'), { count: 5 });

    const passwordConfirmSchema = refine(
      schema({
        password: field(String, { minLength: 8 }),
        confirm: field(String),
      }),
      (data) => data.password === data.confirm,
      'Passwords must match',
      'password_mismatch',
    );
    assert.deepEqual(
      passwordConfirmSchema.parse({ password: 'secret123', confirm: 'secret123' }),
      { password: 'secret123', confirm: 'secret123' },
    );
    const mismatch = passwordConfirmSchema.safeParse({ password: 'secret123', confirm: 'other' });
    assert.equal(mismatch.success, false);
    const mismatchErr = mismatch.errors[0];
    assert.ok(mismatchErr !== undefined);
    assert.equal(mismatchErr.code, 'password_mismatch');
    assert.equal(mismatchErr.message, 'Passwords must match');
  });

  it('throws AppError (VALIDATION_ERROR, 400) with accurate nested paths like user.addresses[1].zip', () => {
    const AddressSchema = schema({
      zip: field(String, { pattern: /^\d{5}$/ }),
      city: field(String, { nonEmpty: true }),
    });

    const PayloadSchema = schema({
      user: schema({
        addresses: arrayOf(AddressSchema, { minLength: 1 }),
      }),
    });

    const input = {
      user: {
        addresses: [
          { zip: '12345', city: 'Sao Paulo' },
          { zip: 'BAD', city: 'Rio' },
        ],
      },
    };

    const safe = safeParse(PayloadSchema, input);
    assert.equal(safe.success, false);
    assert.equal(safe.errors.length, 1);
    const safeErr = safe.errors[0];
    assert.ok(safeErr !== undefined);
    assert.equal(safeErr.path, 'user.addresses[1].zip');
    assert.equal(safeErr.code, 'invalid_pattern');
    assert.equal(typeof safeErr.message, 'string');

    assert.throws(
      () => parse(PayloadSchema, input),
      (err: unknown): boolean => {
        if (!isAppError(err)) {
          return false;
        }
        assert.equal(err.code, 'VALIDATION_ERROR');
        assert.equal(err.statusCode, 400);
        const detail = err.details?.[0];
        assert.ok(detail !== undefined);
        assert.equal(detail.path, 'user.addresses[1].zip');
        assert.equal(detail.code, 'invalid_pattern');
        return true;
      },
    );
  });

  it('verifies deep immutability and standalone optional behavior', () => {
    const optNum = optional(field(Number, { coerce: true }));
    type OptNum = Infer<typeof optNum>;
    const _checkOpt: Expect<Equal<OptNum, number | undefined>> = true;
    assert.equal(_checkOpt, true);

    assert.equal(optNum.parse(undefined), undefined);
    assert.equal(optNum.parse('10'), 10);
    assert.equal(optNum.safeParse('abc').success, false);

    const NestedSchema = schema({
      items: arrayOf(schema({ label: field(String) })),
      meta: recordOf(field(String)),
    });
    const output = NestedSchema.parse({
      items: [{ label: 'one' }],
      meta: { env: 'prod' },
    });

    assert.equal(Object.isFrozen(output), true);
    assert.equal(Object.isFrozen(output.items), true);
    assert.equal(Object.isFrozen(output.items[0]), true);
    assert.equal(Object.isFrozen(output.meta), true);
  });
});
