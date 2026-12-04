export interface CategoryDto {
  readonly id: number;
  readonly name: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CreateCategoryInputDto {
  readonly name: string;
}

export interface UpdateCategoryInputDto {
  readonly id: number;
  readonly name: string;
}

export interface CategoriesListDto {
  readonly categories: readonly CategoryDto[];
}
