import {
  arrayOf,
  numberField,
  optional,
  refine,
  schema,
  stringField,
} from '../../core/schema/index.js';

export const planIdParamSchema = schema({
  plan_id: numberField({ coerce: true, int: true, positive: true }),
});

export const planCourseParamsSchema = schema({
  plan_id: numberField({ coerce: true, int: true, positive: true }),
  course_id: numberField({ coerce: true, int: true, positive: true }),
});

export const createPlanBodySchema = schema({
  name: stringField({ trim: true, nonEmpty: true }),
  value: numberField({ min: 0 }),
});

export const updatePlanBodySchema = refine(
  schema({
    name: optional(stringField({ trim: true, nonEmpty: true })),
    value: optional(numberField({ min: 0 })),
  }),
  (val): boolean => val.name !== undefined || val.value !== undefined,
  'At least one field (name or value) must be provided',
  'empty_update',
);

export const linkPlanCoursesBodySchema = schema({
  course_ids: arrayOf(numberField({ int: true, positive: true }), { minLength: 1 }),
});
