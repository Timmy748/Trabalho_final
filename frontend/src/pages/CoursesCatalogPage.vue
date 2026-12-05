<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import BaseButton from '@/components/atoms/BaseButton.vue';
import BaseInput from '@/components/atoms/BaseInput.vue';
import HeadingText from '@/components/atoms/HeadingText.vue';
import TagChip from '@/components/atoms/TagChip.vue';
import AppHeader from '@/components/molecules/AppHeader.vue';
import ContinueCourseCard from '@/components/molecules/ContinueCourseCard.vue';
import CourseCard from '@/components/molecules/CourseCard.vue';
import {
  useAuthSession,
  useGetCategories,
  useGetCourseBySlug,
  useGetCourseProgress,
  useGetCourses,
} from '@/composables/api';
import type {
  CourseDetailsDto,
  CourseDto,
  CourseProgressDto,
  ListCoursesQuery,
} from '@/types/api';

interface ContinueCourseSummary {
  readonly courseName: string;
  readonly courseSlug: string;
  readonly lessonTitle: string;
  readonly lessonSlug: string;
  readonly description: string;
  readonly completionPercentage: number;
}

const SEARCH_DEBOUNCE_MS = 300;
const SKELETON_COUNT = 3;

const router = useRouter();
const { user, isAuthenticated } = useAuthSession();

const categoriesOp = useGetCategories();
const coursesOp = useGetCourses();
const courseProgressOp = useGetCourseProgress();
const courseBySlugOp = useGetCourseBySlug();

const selectedCategoryId = ref<number | null>(null);
const searchQuery = ref('');
const continueCourse = ref<ContinueCourseSummary | null>(null);
const hasResolvedInitialProgress = ref(false);

let searchTimer: ReturnType<typeof setTimeout> | null = null;
let continueResolutionVersion = 0;

const headerTitle = computed(() => user.value?.username || 'Plataforma de Cursos');
const headerSubtitle = computed(() => user.value?.active_plan?.plan_name || 'Catálogo aberto');

const categories = computed(() => categoriesOp.data.value?.categories ?? []);
const courses = computed(() => coursesOp.data.value?.courses ?? []);

const categoryNameById = computed(() => {
  const map = new Map<number, string>();
  for (const category of categories.value) {
    map.set(category.id, category.name);
  }
  return map;
});

const isInitialLoading = computed(
  () => coursesOp.isLoading.value && coursesOp.data.value === null && coursesOp.error.value === null,
);
const isRefreshing = computed(
  () => coursesOp.isLoading.value && coursesOp.data.value !== null,
);
const catalogErrorMessage = computed(() => coursesOp.error.value?.message ?? null);
const hasActiveFilters = computed(
  () => selectedCategoryId.value !== null || searchQuery.value.trim().length > 0,
);
const isEmptyCatalog = computed(
  () => !coursesOp.isLoading.value && coursesOp.error.value === null && courses.value.length === 0,
);

function buildCoursesQuery(): ListCoursesQuery | undefined {
  const trimmedSearch = searchQuery.value.trim();
  const categoryId = selectedCategoryId.value;
  if (categoryId === null && trimmedSearch.length === 0) {
    return undefined;
  }
  return {
    ...(categoryId !== null ? { category_id: categoryId } : {}),
    ...(trimmedSearch.length > 0 ? { search: trimmedSearch } : {}),
  };
}

function resolveCourseCategories(categoryIds: readonly number[]): string[] {
  const names: string[] = [];
  for (const categoryId of categoryIds) {
    const name = categoryNameById.value.get(categoryId);
    if (name !== undefined) {
      names.push(name);
    }
  }
  return names;
}

function isCourseInProgress(progress: CourseProgressDto): boolean {
  if (progress.lessons.length === 0) {
    return false;
  }
  const hasStarted =
    progress.completedLessons > 0 ||
    progress.completionPercentage > 0 ||
    progress.lessons.some((lesson) => lesson.completed || lesson.watchedSeconds > 0);
  const hasRemaining =
    progress.totalPublishedLessons > 0
      ? progress.completedLessons < progress.totalPublishedLessons
      : progress.lessons.some((lesson) => !lesson.completed);
  return hasStarted && hasRemaining;
}

function findNextUncompletedLesson(
  details: CourseDetailsDto,
  progress: CourseProgressDto,
): { title: string; slug: string; description: string } | null {
  const progressById = new Map(
    progress.lessons.map((lesson) => [lesson.lessonId, lesson] as const),
  );
  const sortedModules = [...details.modules].sort((a, b) => a.order - b.order);
  for (const moduleItem of sortedModules) {
    const sortedLessons = [...moduleItem.lessons]
      .filter((lesson) => lesson.published)
      .sort((a, b) => a.order - b.order);
    for (const lesson of sortedLessons) {
      const entry = progressById.get(lesson.id);
      if (entry === undefined || !entry.completed) {
        return {
          title: lesson.title,
          slug: lesson.slug,
          description: lesson.description || details.description,
        };
      }
    }
  }
  const fallbackLesson = progress.lessons.find((lesson) => !lesson.completed);
  if (fallbackLesson === undefined) {
    return null;
  }
  return {
    title: fallbackLesson.title,
    slug: fallbackLesson.slug,
    description: details.description,
  };
}

function isStaleResolution(version: number): boolean {
  return version !== continueResolutionVersion || !isAuthenticated.value;
}

async function resolveContinueCourse(candidateCourses: readonly CourseDto[]): Promise<void> {
  const version = ++continueResolutionVersion;
  hasResolvedInitialProgress.value = true;

  for (const course of candidateCourses) {
    if (isStaleResolution(version)) {
      return;
    }
    try {
      const progress = await courseProgressOp.execute(course.slug);
      if (isStaleResolution(version)) {
        return;
      }
      if (!isCourseInProgress(progress)) {
        continue;
      }
      const details = await courseBySlugOp.execute(course.slug);
      if (isStaleResolution(version)) {
        return;
      }
      const nextLesson = findNextUncompletedLesson(details, progress);
      if (nextLesson !== null) {
        continueCourse.value = {
          courseName: details.name,
          courseSlug: details.slug,
          lessonTitle: nextLesson.title,
          lessonSlug: nextLesson.slug,
          description: nextLesson.description,
          completionPercentage: progress.completionPercentage,
        };
        return;
      }
    } catch {
      continue;
    }
  }

  if (!isStaleResolution(version)) {
    continueCourse.value = null;
  }
}

async function loadCategories(): Promise<void> {
  try {
    await categoriesOp.execute();
  } catch {
    return;
  }
}

async function loadCourses(): Promise<readonly CourseDto[] | null> {
  try {
    const result = await coursesOp.execute(buildCoursesQuery());
    return result.courses;
  } catch {
    return null;
  }
}

async function initializeCatalog(): Promise<void> {
  const [, loadedCourses] = await Promise.all([loadCategories(), loadCourses()]);
  if (loadedCourses !== null && isAuthenticated.value) {
    await resolveContinueCourse(loadedCourses);
  }
}

function handleCategorySelect(categoryId: number | null): void {
  if (selectedCategoryId.value === categoryId) {
    return;
  }
  selectedCategoryId.value = categoryId;
  if (searchTimer !== null) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
  void loadCourses();
}

function handleSearchUpdate(nextValue: string): void {
  searchQuery.value = nextValue;
  if (searchTimer !== null) {
    clearTimeout(searchTimer);
  }
  searchTimer = setTimeout(() => {
    searchTimer = null;
    void loadCourses();
  }, SEARCH_DEBOUNCE_MS);
}

function handleClearFilters(): void {
  if (searchTimer !== null) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
  selectedCategoryId.value = null;
  searchQuery.value = '';
  void loadCourses();
}

async function handleRetry(): Promise<void> {
  const coursesPromise = loadCourses();
  const tasks: Promise<unknown>[] = [coursesPromise];
  if (categoriesOp.error.value !== null || categoriesOp.data.value === null) {
    tasks.push(loadCategories());
  }
  await Promise.all(tasks);
  const loadedCourses = await coursesPromise;
  if (
    loadedCourses !== null &&
    isAuthenticated.value &&
    !hasResolvedInitialProgress.value
  ) {
    await resolveContinueCourse(loadedCourses);
  }
}

function handleSelectCourse(slug: string): void {
  void router.push(`/cursos/${slug}`);
}

function handleContinueLesson(lessonSlug: string): void {
  void router.push(`/aulas/${lessonSlug}`);
}

watch(isAuthenticated, (authenticated) => {
  if (!authenticated) {
    continueResolutionVersion += 1;
    continueCourse.value = null;
    hasResolvedInitialProgress.value = false;
    return;
  }
  if (!hasResolvedInitialProgress.value && courses.value.length > 0) {
    void resolveContinueCourse(courses.value);
  }
});

onMounted(() => {
  void initializeCatalog();
});

onBeforeUnmount(() => {
  if (searchTimer !== null) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
  continueResolutionVersion += 1;
});
</script>

<template>
  <div class="p-courses">
    <AppHeader
      :title="headerTitle"
      :subtitle="headerSubtitle"
      active-route="courses"
      :avatar-src="user?.profile_picture ?? null"
      :username="user?.username ?? null"
      :is-authenticated="isAuthenticated"
    />

    <main class="p-courses__main">
      <section
        v-if="continueCourse !== null"
        class="p-courses__continue"
        aria-label="Continuar estudando"
      >
        <ContinueCourseCard
          :course-name="continueCourse.courseName"
          :course-slug="continueCourse.courseSlug"
          :lesson-title="continueCourse.lessonTitle"
          :lesson-slug="continueCourse.lessonSlug"
          :description="continueCourse.description"
          :completion-percentage="continueCourse.completionPercentage"
          @continue="handleContinueLesson"
        />
      </section>

      <section class="p-courses__catalog" aria-label="Catálogo de cursos">
        <div class="p-courses__toolbar">
          <HeadingText
            as="h1"
            size="title"
            weight="bold"
            class="p-courses__heading"
          >
            Cursos
          </HeadingText>

          <div class="p-courses__search">
            <BaseInput
              :model-value="searchQuery"
              type="search"
              placeholder="Buscar cursos..."
              @update:model-value="handleSearchUpdate"
            />
          </div>
        </div>

        <div class="p-courses__filters" role="group" aria-label="Filtrar por categoria">
          <TagChip
            label="Todas"
            interactive
            :active="selectedCategoryId === null"
            @click="handleCategorySelect(null)"
          />
          <TagChip
            v-for="category in categories"
            :key="category.id"
            :label="category.name"
            interactive
            :active="selectedCategoryId === category.id"
            @click="handleCategorySelect(category.id)"
          />
        </div>

        <div
          v-if="catalogErrorMessage !== null"
          class="p-courses__feedback p-courses__feedback--error"
          role="alert"
        >
          <HeadingText as="h2" size="heading" weight="medium">
            Não foi possível carregar os cursos
          </HeadingText>
          <p class="p-courses__feedback-message">
            {{ catalogErrorMessage }}
          </p>
          <BaseButton
            variant="primary"
            label="Tentar novamente"
            @click="handleRetry"
          />
        </div>

        <div
          v-else-if="isInitialLoading"
          class="p-courses__grid p-courses__grid--skeleton"
          role="status"
          aria-busy="true"
          aria-label="Carregando cursos"
        >
          <article
            v-for="index in SKELETON_COUNT"
            :key="index"
            class="p-courses__skeleton-card"
          >
            <div class="p-courses__skeleton-cover" />
            <div class="p-courses__skeleton-line p-courses__skeleton-line--title" />
            <div class="p-courses__skeleton-line" />
            <div class="p-courses__skeleton-line p-courses__skeleton-line--short" />
          </article>
        </div>

        <div
          v-else-if="isEmptyCatalog"
          class="p-courses__feedback p-courses__feedback--empty"
          role="status"
        >
          <HeadingText as="h2" size="heading" weight="medium">
            Nenhum curso encontrado
          </HeadingText>
          <p class="p-courses__feedback-message">
            {{
              hasActiveFilters
                ? 'Tente ajustar a busca ou selecionar outra categoria.'
                : 'Novos cursos estarão disponíveis em breve.'
            }}
          </p>
          <BaseButton
            v-if="hasActiveFilters"
            variant="secondary"
            label="Limpar filtros"
            @click="handleClearFilters"
          />
        </div>

        <div
          v-else
          class="p-courses__grid"
          :class="{ 'is-loading': isRefreshing }"
          :aria-busy="coursesOp.isLoading.value ? 'true' : undefined"
        >
          <CourseCard
            v-for="course in courses"
            :key="course.id"
            :name="course.name"
            :slug="course.slug"
            :description="course.description"
            :thumbnail-url="course.thumbnailUrl"
            :categories="resolveCourseCategories(course.categoryIds)"
            @select="handleSelectCourse"
          />
        </div>
      </section>
    </main>
  </div>
</template>

<style scoped>
.p-courses {
  min-height: 100vh;
  padding: var(--space-card);
  background-color: var(--surface-canvas);
  color: var(--text-primary);
}

.p-courses__main {
  display: flex;
  flex-direction: column;
  gap: var(--space-section);
  width: 100%;
  max-width: 1360px;
  margin-inline: auto;
  padding-block: var(--space-feature);
}

.p-courses__continue {
  width: 100%;
}

.p-courses__catalog {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
}

.p-courses__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-control);
}

.p-courses__search {
  width: 100%;
  max-width: 320px;
}

.p-courses__filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-compact);
}

.p-courses__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-card);
  transition: opacity var(--duration-ui) var(--ease-hover);
}

.p-courses__grid.is-loading {
  opacity: 0.65;
}

.p-courses__skeleton-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-element);
  padding: var(--space-card);
  border: var(--border-width-subtle) solid var(--border-subtle);
  border-radius: var(--radius-card);
  background-color: var(--surface-subtle);
}

.p-courses__skeleton-cover {
  width: 100%;
  aspect-ratio: 382 / 160;
  border-radius: var(--radius-card);
  background-color: var(--surface-muted);
}

.p-courses__skeleton-line {
  height: var(--space-control);
  border-radius: var(--radius-badge);
  background-color: var(--surface-muted);
}

.p-courses__skeleton-line--title {
  width: 65%;
  height: var(--space-card);
}

.p-courses__skeleton-line--short {
  width: 45%;
}

.p-courses__feedback {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-element);
  padding: var(--space-card);
  border: var(--border-width-subtle) solid var(--border-subtle);
  border-radius: var(--radius-card);
  background-color: var(--surface-muted);
}

.p-courses__feedback--error {
  border-color: var(--status-danger);
}

.p-courses__feedback-message {
  color: var(--text-secondary);
  font-size: var(--text-size-body);
  line-height: var(--p-line-height-normal);
}

@media (max-width: 1024px) {
  .p-courses__grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 640px) {
  .p-courses {
    padding: var(--space-control);
  }

  .p-courses__main {
    gap: var(--space-card);
    padding-block: var(--space-card);
  }

  .p-courses__search {
    max-width: 100%;
  }

  .p-courses__grid {
    grid-template-columns: 1fr;
  }
}
</style>
