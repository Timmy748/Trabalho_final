import type { Migration } from '../src/infra/db/migrator.ts';
import { migration001CreateUsers } from './001_create_users.ts';
import { migration002CreateRefreshTokens } from './002_create_refresh_tokens.ts';
import { migration003CreatePlans } from './003_create_plans.ts';
import { migration004CreateCourses } from './004_create_courses.ts';
import { migration005CreateUserPlans } from './005_create_user_plans.ts';
import { migration006CreatePlanCourses } from './006_create_plan_courses.ts';
import { migration007CreateCategories } from './007_create_categories.ts';
import { migration008CreateCategoriesCourses } from './008_create_categories_courses.ts';
import { migration009CreateModules } from './009_create_modules.ts';
import { migration010CreateLessons } from './010_create_lessons.ts';
import { migration011CreateUserLessons } from './011_create_user_lessons.ts';

export const allMigrations: readonly Migration[] = Object.freeze([
  migration001CreateUsers,
  migration002CreateRefreshTokens,
  migration003CreatePlans,
  migration004CreateCourses,
  migration005CreateUserPlans,
  migration006CreatePlanCourses,
  migration007CreateCategories,
  migration008CreateCategoriesCourses,
  migration009CreateModules,
  migration010CreateLessons,
  migration011CreateUserLessons,
]);
