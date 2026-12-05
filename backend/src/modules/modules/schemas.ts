import {
  arrayOf,
  numberField,
  optional,
  schema,
  stringField,
} from '../../core/schema/index.js';

export const courseIdParamSchema = schema({
  course_id: numberField({ coerce: true, int: true, positive: true }),
});

export const courseModulesSlugParamSchema = schema({
  slug: numberField({ coerce: true, int: true, positive: true }),
});

export const moduleIdParamSchema = schema({
  module_id: numberField({ coerce: true, int: true, positive: true }),
});

export const createModuleBodySchema = schema({
  title: stringField({ trim: true, nonEmpty: true }),
  order: optional(numberField({ int: true, min: 0 })),
});

export const updateModuleBodySchema = schema({
  title: stringField({ trim: true, nonEmpty: true }),
});

export const reorderModulesBodySchema = schema({
  module_ids: arrayOf(numberField({ int: true, positive: true }), { minLength: 1 }),
});
