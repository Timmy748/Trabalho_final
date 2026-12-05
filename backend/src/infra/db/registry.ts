import { createRefreshTokensRepository } from '../../modules/auth/index.js';
import { createCategoriesRepository } from '../../modules/categories/index.js';
import { createCoursesRepository } from '../../modules/courses/index.js';
import { createLessonsRepository } from '../../modules/lessons/index.js';
import { createModulesRepository } from '../../modules/modules/index.js';
import { createPlansRepository } from '../../modules/plans/index.js';
import { createProgressRepository } from '../../modules/progress/index.js';
import {
  createUserPlansRepository,
  createUsersRepository,
} from '../../modules/users/repository.js';
import { createUnitOfWork, type CreateUnitOfWorkDeps, type UnitOfWork } from './uow.js';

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
