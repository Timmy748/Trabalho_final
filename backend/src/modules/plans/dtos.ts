export interface PlanDto {
  readonly id: number;
  readonly name: string;
  readonly value: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PlanCourseSummaryDto {
  readonly id: number;
  readonly name: string;
  readonly slug: string;
  readonly description: string;
  readonly thumbnailUrl: string | null;
}

export type PlanDetailsDto = PlanDto & {
  readonly courses: readonly PlanCourseSummaryDto[];
};

export interface CreatePlanInput {
  readonly name: string;
  readonly value: number;
}

export interface UpdatePlanInput {
  readonly name?: string;
  readonly value?: number;
}

export interface LinkCoursesToPlanInput {
  readonly planId: number;
  readonly courseIds: readonly number[];
}

export interface UnlinkCourseFromPlanInput {
  readonly planId: number;
  readonly courseId: number;
}
