import { numberField, schema } from '../../core/schema/index.js';

export const courseIdParamSchema = schema({
  course_id: numberField({ coerce: true, int: true, positive: true }),
});

export const courseProgressSlugParamSchema = schema({
  slug: numberField({ coerce: true, int: true, positive: true }),
});

export const lessonIdParamSchema = schema({
  lesson_id: numberField({ coerce: true, int: true, positive: true }),
});

export const updateWatchedSecondsBodySchema = schema({
  watched_seconds: numberField({ int: true, min: 0 }),
});
