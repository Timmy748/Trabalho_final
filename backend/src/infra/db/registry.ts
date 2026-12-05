import { createRefreshTokensRepository } from '../../modules/auth/index.ts';
import { createCategoriesRepository } from '../../modules/categories/index.ts';
import { createCoursesRepository } from '../../modules/courses/index.ts';
import { createLessonsRepository } from '../../modules/lessons/index.ts';
import { createModulesRepository } from '../../modules/modules/index.ts';
import { createPlansRepository } from '../../modules/plans/index.ts';
import { createProgressRepository } from '../../modules/progress/index.ts';
import {
  createUserPlansRepository,
  createUsersRepository,
} from '../../modules/users/repository.ts';
import { createUnitOfWork, type CreateUnitOfWorkDeps, type UnitOfWork } from './uow.ts';

/**
 * Central repository registry composing all domain SQLite repository factories
 * for the application Unit of Work.
 */
export const appRepositoryRegistry = Object.freeze({
  users: createUsersRepository,
  userPlans: createUserPlansRepository,
  refreshTokens: createRefreshTokensRepository,
  plans: createPlansRepository,
  categories: createCategoriesRepository,
  courses: createCoursesRepository,
  modules: createModulesRepository,
  lessons: createLessonsRepository,
  progress: createProgressRepository,
});

export type AppRepositoryRegistry = typeof appRepositoryRegistry;

export type AppUnitOfWork = UnitOfWork<AppRepositoryRegistry>;

/**
 * Creates the application-wide functional Unit of Work (`withUoW`) bound to `dbPath`.
 */
export const createAppUnitOfWork = (
  dbPath: string,
  deps?: CreateUnitOfWorkDeps,
): AppUnitOfWork => createUnitOfWork(dbPath, appRepositoryRegistry, deps);
