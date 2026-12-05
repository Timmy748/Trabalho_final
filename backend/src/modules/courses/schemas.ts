import {
  arrayOf,
  booleanField,
  nullable,
  numberField,
  optional,
  refine,
  schema,
  stringField,
} from '../../core/schema/index.ts';

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const courseIdParamSchema = schema({
  course_id: numberField({ coerce: true, int: true, positive: true }),
});

export const courseSlugParamSchema = schema({
  slug: stringField({ trim: true, nonEmpty: true, maxLength: 200 }),
});

export const listCoursesQuerySchema = schema({
  category_id: optional(numberField({ coerce: true, int: true, positive: true })),
  search: optional(stringField({ trim: true })),
});

export const createCourseBodySchema = schema({
  name: stringField({ trim: true, nonEmpty: true, maxLength: 200 }),
  slug: optional(stringField({ trim: true, nonEmpty: true, maxLength: 200, regex: SLUG_REGEX })),
  description: stringField({ trim: true }),
  thumbnail_url: optional(nullable(stringField({ trim: true, nonEmpty: true }))),
  category_ids: optional(arrayOf(numberField({ int: true, positive: true }))),
});

export const updateCourseBodySchema = refine(
  schema({
    name: optional(stringField({ trim: true, nonEmpty: true, maxLength: 200 })),
    slug: optional(stringField({ trim: true, nonEmpty: true, maxLength: 200, regex: SLUG_REGEX })),
    description: optional(stringField({ trim: true })),
    thumbnail_url: optional(nullable(stringField({ trim: true, nonEmpty: true }))),
    category_ids: optional(arrayOf(numberField({ int: true, positive: true }))),
  }),
  (val): boolean =>
    val.name !== undefined ||
    val.slug !== undefined ||
    val.description !== undefined ||
    val.thumbnail_url !== undefined ||
    val.category_ids !== undefined,
  'At least one field (name, slug, description, thumbnail_url, or category_ids) must be provided',
  'empty_update',
);

export const publishCourseLessonsBodySchema = schema({
  published: booleanField(),
});
