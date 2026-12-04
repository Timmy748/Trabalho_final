import type { Migration } from '../src/infra/db/migrator.js';
import { migration001CreateUsers } from './001_create_users.js';
import { migration002CreateRefreshTokens } from './002_create_refresh_tokens.js';
import { migration003CreatePlans } from './003_create_plans.js';
import { migration004CreateCourses } from './004_create_courses.js';
import { migration005CreateUserPlans } from './005_create_user_plans.js';
import { migration006CreatePlanCourses } from './006_create_plan_courses.js';
import { migration007CreateCategories } from './007_create_categories.js';
import { migration008CreateCategoriesCourses } from './008_create_categories_courses.js';
import { migration009CreateModules } from './009_create_modules.js';
import { migration010CreateLessons } from './010_create_lessons.js';
import { migration011CreateUserLessons } from './011_create_user_lessons.js';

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
