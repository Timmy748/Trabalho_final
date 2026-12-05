import type { JsonValue } from '../../core/schema/index.ts';

export type UserRole = 'student' | 'admin';

export type UserPreferences = Readonly<Record<string, JsonValue>>;

export interface UserEntity {
  readonly id: number;
  readonly email: string;
  readonly username: string;
  readonly passwordHash: string;
  readonly profilePicture: string | null;
  readonly preferences: UserPreferences;
  readonly role: UserRole;
  readonly active: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PublicUserDto {
  readonly id: number;
  readonly email: string;
  readonly username: string;
  readonly profile_picture: string | null;
  readonly preferences: UserPreferences;
  readonly role: UserRole;
  readonly active: boolean;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface UserPlanDto {
  readonly id: number;
  readonly user_id: number;
  readonly plan_id: number;
  readonly plan_name: string;
  readonly payment_value: number;
  readonly created_at: string;
  readonly expires_at: string;
}

export interface UserWithActivePlanDto extends PublicUserDto {
  readonly active_plan: UserPlanDto | null;
}

export interface PaginatedUsersDto {
  readonly items: readonly PublicUserDto[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
  readonly total_pages: number;
}

export interface UserAuthContext {
  readonly userId: number;
  readonly role: string;
  readonly email: string;
}

export interface UpdateMeInput {
  readonly userId: number;
  readonly username?: string;
  readonly preferences?: UserPreferences;
  readonly profile_picture?: string | null;
  readonly password?: string;
  readonly current_password?: string;
}

export interface DeleteMeResult {
  readonly deleted: true;
  readonly clearCookies: true;
}

export interface ListUsersInput {
  readonly page: number;
  readonly limit: number;
  readonly role?: UserRole;
  readonly active?: boolean;
  readonly search?: string;
}

export interface AdminUpdateUserInput {
  readonly userId: number;
  readonly role?: UserRole;
  readonly active?: boolean;
}

export interface AssignUserPlanInput {
  readonly userId: number;
  readonly plan_id: number;
  readonly payment_value: number;
  readonly duration_days: number;
  readonly expires_at?: string;
}

/**
 * Projects a full UserEntity onto a safe PublicUserDto without passwordHash.
 */
export const toPublicUserDto = (user: UserEntity): PublicUserDto =>
  Object.freeze({
    id: user.id,
    email: user.email,
    username: user.username,
    profile_picture: user.profilePicture,
    preferences: user.preferences,
    role: user.role,
    active: user.active,
    created_at: user.createdAt,
    updated_at: user.updatedAt,
  });
