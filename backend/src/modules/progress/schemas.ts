import { numberField, refine, schema, stringField } from '../../core/schema/index.ts';

export const courseIdParamSchema = schema({
  course_id: numberField({ coerce: true, int: true, positive: true }),
});

export const courseProgressSlugParamSchema = schema({
  slug: refine(
    stringField({ trim: true, minLength: 1 }),
    (value: string): boolean => !/^(?:0|-\d+)$/.test(value),
    'Course identifier must be a positive integer or slug',
  ),
});

export const lessonIdParamSchema = schema({
  lesson_id: numberField({ coerce: true, int: true, positive: true }),
});

export const updateWatchedSecondsBodySchema = schema({
  watched_seconds: numberField({ int: true, min: 0 }),
});
