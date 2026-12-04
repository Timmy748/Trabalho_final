import { numberField, schema, stringField } from '../../core/schema/index.js';

export const categoryIdParamSchema = schema({
  category_id: numberField({ coerce: true, int: true, positive: true }),
});

export const createCategoryBodySchema = schema({
  name: stringField({ trim: true, nonEmpty: true, maxLength: 120 }),
});

export const updateCategoryBodySchema = schema({
  name: stringField({ trim: true, nonEmpty: true, maxLength: 120 }),
});
