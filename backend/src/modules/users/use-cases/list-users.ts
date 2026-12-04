import { toPublicUserDto, type ListUsersInput, type PaginatedUsersDto } from '../dtos.js';
import type { UsersUnitOfWork } from '../repository.js';

export interface ListUsersDeps {
  readonly withUoW: UsersUnitOfWork;
}

export type ListUsersUseCase = (input: ListUsersInput) => Promise<PaginatedUsersDto>;

/**
 * Lists users with pagination and optional role, active status, and search filters.
 */
export const createListUsersUseCase = (deps: ListUsersDeps): ListUsersUseCase =>
  (input: ListUsersInput): Promise<PaginatedUsersDto> =>
    deps.withUoW({ repos: { users: true }, mode: 'read' }, (repos) => {
      const result = repos.users.listUsers({
        page: input.page,
        limit: input.limit,
        ...(input.role !== undefined ? { role: input.role } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
        ...(input.search !== undefined ? { search: input.search } : {}),
      });

      const items = Object.freeze(result.items.map(toPublicUserDto));
      const totalPages = Math.ceil(result.total / input.limit);

      return Object.freeze({
        items,
        total: result.total,
        page: input.page,
        limit: input.limit,
        total_pages: totalPages,
      });
    });
