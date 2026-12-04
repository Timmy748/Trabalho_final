/**
 * Immutable representation of a subscription plan.
 */
export interface PlanDto {
  readonly id: number;
  readonly name: string;
  readonly value: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * Immutable summary of a course associated with a plan.
 */
export interface PlanCourseSummaryDto {
  readonly id: number;
  readonly name: string;
  readonly slug: string;
  readonly description: string;
  readonly thumbnailUrl: string | null;
}

/**
 * Immutable plan details including its associated courses.
 */
export type PlanDetailsDto = PlanDto & {
  readonly courses: readonly PlanCourseSummaryDto[];
};

/**
 * Input DTO for creating a new plan.
 */
export interface CreatePlanInput {
  readonly name: string;
  readonly value: number;
}

/**
 * Input DTO for partially updating an existing plan.
 */
export interface UpdatePlanInput {
  readonly name?: string;
  readonly value?: number;
}

/**
 * Input DTO for linking one or more courses to a plan.
 */
export interface LinkCoursesToPlanInput {
  readonly planId: number;
  readonly courseIds: readonly number[];
}

/**
 * Input DTO for unlinking a course from a plan.
 */
export interface UnlinkCourseFromPlanInput {
  readonly planId: number;
  readonly courseId: number;
}
