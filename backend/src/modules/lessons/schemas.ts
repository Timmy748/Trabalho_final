import {
  arrayOf,
  booleanField,
  nullable,
  numberField,
  optional,
  refine,
  schema,
  stringField,
  withDefault,
} from '../../core/schema/index.js';
import type { ContentBlockDto } from './dtos.js';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const contentBlockSchema = schema({
  title: stringField(),
  body: stringField(),
  cite: optional(nullable(stringField())),
  image: optional(nullable(stringField())),
});

export const lessonIdParamSchema = schema({
  lesson_id: numberField({ coerce: true, int: true, positive: true }),
});

export const lessonSlugParamSchema = schema({
  slug: stringField({ trim: true, nonEmpty: true }),
});

export const lessonStreamParamsSchema = schema({
  slug: stringField({ trim: true, nonEmpty: true }),
  file: stringField({ nonEmpty: true }),
});

export const lessonStatusSlugParamSchema = schema({
  slug: numberField({ coerce: true, int: true, positive: true }),
});

export const moduleIdParamSchema = schema({
  module_id: numberField({ coerce: true, int: true, positive: true }),
});

const DEFAULT_CONTENT_BLOCKS: readonly ContentBlockDto[] = Object.freeze([]);

export const createLessonBodySchema = schema({
  title: stringField({ trim: true, nonEmpty: true, maxLength: 200 }),
  slug: stringField({ trim: true, nonEmpty: true, maxLength: 200, pattern: SLUG_PATTERN }),
  description: stringField(),
  difficulty: stringField({ trim: true, nonEmpty: true, maxLength: 50 }),
  content_blocks: withDefault(arrayOf(contentBlockSchema), DEFAULT_CONTENT_BLOCKS),
  reading_duration: withDefault(numberField({ int: true, min: 0 }), 0),
  is_free: withDefault(booleanField(), false),
  published: withDefault(booleanField(), false),
  order: optional(numberField({ int: true, min: 0 })),
});

export const updateLessonBodySchema = refine(
  schema({
    title: optional(stringField({ trim: true, nonEmpty: true, maxLength: 200 })),
    slug: optional(
      stringField({ trim: true, nonEmpty: true, maxLength: 200, pattern: SLUG_PATTERN }),
    ),
    description: optional(stringField()),
    difficulty: optional(stringField({ trim: true, nonEmpty: true, maxLength: 50 })),
    content_blocks: optional(arrayOf(contentBlockSchema)),
    reading_duration: optional(numberField({ int: true, min: 0 })),
    is_free: optional(booleanField()),
    published: optional(booleanField()),
    module_id: optional(numberField({ int: true, positive: true })),
  }),
  (val): boolean =>
    val.title !== undefined ||
    val.slug !== undefined ||
    val.description !== undefined ||
    val.difficulty !== undefined ||
    val.content_blocks !== undefined ||
    val.reading_duration !== undefined ||
    val.is_free !== undefined ||
    val.published !== undefined ||
    val.module_id !== undefined,
  'At least one field must be provided for update',
  'empty_update',
);

export const bulkPublishLessonsBodySchema = schema({
  lesson_ids: arrayOf(numberField({ int: true, positive: true }), { minLength: 1 }),
  published: booleanField(),
});

export const reorderLessonsBodySchema = schema({
  lesson_ids: arrayOf(numberField({ int: true, positive: true }), { minLength: 1 }),
});
