<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { ChevronLeft, ChevronRight, Check } from 'kubai-icons-vue/line';
import courseCoverSample from '@/assets/figma/course-cover-sample.png';
import BaseButton from '@/components/atoms/BaseButton.vue';
import DifficultyBadge from '@/components/atoms/DifficultyBadge.vue';
import HeadingText from '@/components/atoms/HeadingText.vue';
import QuoteBlock from '@/components/atoms/QuoteBlock.vue';
import AppHeader from '@/components/molecules/AppHeader.vue';
import ContentSwitch from '@/components/molecules/ContentSwitch.vue';
import CourseModuleGroup, { type CourseModuleLesson } from '@/components/molecules/CourseModuleGroup.vue';
import VideoPlayer from '@/components/organisms/VideoPlayer.vue';
import {
  useGetCourseBySlug,
  useGetCourses,
} from '@/composables/api/courses';
import {
  useGetLessonBySlug,
  useGetLessonStreamUrl,
} from '@/composables/api/lessons';
import {
  useDeleteLessonComplete,
  useGetCourseProgress,
  usePatchLessonProgress,
  usePostLessonComplete,
} from '@/composables/api/progress';
import { resolveAssetUrl } from '@/composables/api/uploads';
import { useAuthSession } from '@/composables/api/useAuthSession';
import {
  getPreferredLessonMode,
  setPreferredLessonMode,
  type LessonContentMode,
} from '@/composables/useLessonModePreference';
import {
  isApiClientError,
  type CourseDetailsDto,
  type CourseProgressDto,
  type LessonWithCourseDto,
  type PublicCourseLessonDto,
} from '@/types/api';
import { formatReadingMinutes } from '@/utils/formatters';

type PageErrorKind = 'unauthorized' | 'forbidden' | 'not-found' | 'generic';

interface SyllabusModule {
  readonly id: number;
  readonly title: string;
  readonly order: number;
  readonly lessons: readonly CourseModuleLesson[];
}

const route = useRoute();
const router = useRouter();
const authSession = useAuthSession();

const getCourses = useGetCourses();
const getCourseBySlug = useGetCourseBySlug();
const getLessonBySlug = useGetLessonBySlug();
const getCourseProgress = useGetCourseProgress();
const patchLessonProgress = usePatchLessonProgress();
const postLessonComplete = usePostLessonComplete();
const deleteLessonComplete = useDeleteLessonComplete();

const course = ref<CourseDetailsDto | null>(null);
const lesson = ref<LessonWithCourseDto | null>(null);
const courseProgress = ref<CourseProgressDto | null>(null);
const localCompletionOverrides = ref<Readonly<Record<number, boolean>>>({});
const initialSeekSeconds = ref(0);
const contentMode = ref<LessonContentMode>('video');
const isLoadingPage = ref(true);
const pageErrorKind = ref<PageErrorKind | null>(null);
const pageErrorMessage = ref<string | null>(null);
const completionErrorMessage = ref<string | null>(null);

let activeLoadId = 0;

function readRouteParam(value: string | readonly string[] | undefined): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (value !== undefined) {
    const first = value[0];
    if (typeof first === 'string') {
      const trimmed = first.trim();
      return trimmed.length > 0 ? trimmed : null;
    }
  }
  return null;
}

const routeLessonSlug = computed(() => readRouteParam(route.params.lessonSlug as string | readonly string[] | undefined));
const routeCourseSlug = computed(() => readRouteParam(route.params.courseSlug as string | readonly string[] | undefined));

const completedLessonIds = computed<Set<number>>(() => {
  const ids = new Set<number>();
  for (const entry of courseProgress.value?.lessons ?? []) {
    if (entry.completed) {
      ids.add(entry.lessonId);
    }
  }
  for (const [rawId, completed] of Object.entries(localCompletionOverrides.value)) {
    const id = Number(rawId);
    if (completed) {
      ids.add(id);
    } else {
      ids.delete(id);
    }
  }
  return ids;
});

const orderedPublishedLessons = computed<readonly PublicCourseLessonDto[]>(() => {
  if (course.value === null) {
    return [];
  }
  const activeSlug = lesson.value?.slug;
  const sortedModules = [...course.value.modules].sort((a, b) => a.order - b.order);
  const items: PublicCourseLessonDto[] = [];
  for (const mod of sortedModules) {
    const sortedLessons = [...mod.lessons]
      .filter((item) => item.published || item.slug === activeSlug)
      .sort((a, b) => a.order - b.order);
    items.push(...sortedLessons);
  }
  return items;
});

const courseModules = computed<readonly SyllabusModule[]>(() => {
  if (course.value === null) {
    return [];
  }
  const activeSlug = lesson.value?.slug;
  const completed = completedLessonIds.value;
  const thumbnailUrl = course.value.thumbnailUrl ?? null;

  return [...course.value.modules]
    .sort((a, b) => a.order - b.order)
    .map((mod) => ({
      id: mod.id,
      title: mod.title,
      order: mod.order,
      lessons: [...mod.lessons]
        .filter((item) => item.published || item.slug === activeSlug)
        .sort((a, b) => a.order - b.order)
        .map((item) => ({
          id: item.id,
          title: item.title,
          slug: item.slug,
          difficulty: item.difficulty,
          isFree: item.isFree,
          completed: completed.has(item.id),
          active: item.slug === activeSlug,
          readingDuration: item.readingDuration,
          thumbnailUrl,
        })),
    }))
    .filter((mod) => mod.lessons.length > 0);
});

const currentLessonIndex = computed(() => {
  const current = lesson.value;
  if (current === null) {
    return -1;
  }
  return orderedPublishedLessons.value.findIndex(
    (item) => item.slug === current.slug || item.id === current.id,
  );
});

const previousLesson = computed<PublicCourseLessonDto | null>(() => {
  const index = currentLessonIndex.value;
  if (index <= 0) {
    return null;
  }
  return orderedPublishedLessons.value[index - 1] ?? null;
});

const nextLesson = computed<PublicCourseLessonDto | null>(() => {
  const index = currentLessonIndex.value;
  if (index < 0 || index >= orderedPublishedLessons.value.length - 1) {
    return null;
  }
  return orderedPublishedLessons.value[index + 1] ?? null;
});

const isCurrentLessonCompleted = computed(() => {
  const current = lesson.value;
  if (current === null) {
    return false;
  }
  return completedLessonIds.value.has(current.id);
});

const isCompletionPending = computed(
  () => postLessonComplete.isLoading.value || deleteLessonComplete.isLoading.value,
);

const hasVideo = computed(() => lesson.value?.videoStatus !== null && lesson.value?.videoStatus !== undefined);

const videoSrc = computed(() => {
  const current = lesson.value;
  if (current === null || current.videoStatus === null) {
    return null;
  }
  return useGetLessonStreamUrl(current.slug, 'master.m3u8');
});

const coverImageSrc = computed(
  () => resolveAssetUrl(course.value?.thumbnailUrl) ?? courseCoverSample,
);

const readingDurationLabel = computed(() => {
  const duration = lesson.value?.readingDuration;
  if (duration === undefined || duration <= 0) {
    return null;
  }
  return formatReadingMinutes(duration);
});

function classifyError(error: unknown): { kind: PageErrorKind; message: string } {
  if (isApiClientError(error)) {
    if (error.status === 401) {
      return { kind: 'unauthorized', message: error.message };
    }
    if (error.status === 403) {
      return { kind: 'forbidden', message: error.message };
    }
    if (error.status === 404) {
      return { kind: 'not-found', message: error.message };
    }
    return { kind: 'generic', message: error.message };
  }
  return { kind: 'generic', message: 'Não foi possível carregar esta aula.' };
}

function selectInitialLessonFromCourse(
  details: CourseDetailsDto,
  progress: CourseProgressDto | null,
): PublicCourseLessonDto | null {
  const sortedModules = [...details.modules].sort((a, b) => a.order - b.order);
  const publishedLessons: PublicCourseLessonDto[] = [];
  for (const mod of sortedModules) {
    const sorted = [...mod.lessons]
      .filter((item) => item.published)
      .sort((a, b) => a.order - b.order);
    publishedLessons.push(...sorted);
  }
  if (publishedLessons.length === 0) {
    return null;
  }
  if (progress !== null) {
    const completedIds = new Set(
      progress.lessons.filter((entry) => entry.completed).map((entry) => entry.lessonId),
    );
    const firstUncompleted = publishedLessons.find((item) => !completedIds.has(item.id));
    if (firstUncompleted !== undefined) {
      return firstUncompleted;
    }
  }
  return publishedLessons[0] ?? null;
}

function resolveInitialSeek(
  targetLesson: LessonWithCourseDto,
  progress: CourseProgressDto | null,
): number {
  const entry = progress?.lessons.find(
    (item) => item.lessonId === targetLesson.id || item.slug === targetLesson.slug,
  );
  if (entry === undefined || !Number.isFinite(entry.watchedSeconds) || entry.watchedSeconds <= 0) {
    return 0;
  }
  return Math.floor(entry.watchedSeconds);
}

function resolveInitialContentMode(targetLesson: LessonWithCourseDto): LessonContentMode {
  return getPreferredLessonMode() ?? (targetLesson.videoStatus !== null ? 'video' : 'text');
}

function handleContentModeChange(nextMode: LessonContentMode): void {
  contentMode.value = nextMode;
  setPreferredLessonMode(nextMode);
}

async function fetchCourseProgressSafely(slug: string): Promise<CourseProgressDto | null> {
  try {
    return await getCourseProgress.execute(slug);
  } catch {
    return null;
  }
}

async function loadByCourseSlug(slug: string, loadId: number): Promise<void> {
  const [courseResult, progressResult] = await Promise.all([
    getCourseBySlug.execute(slug),
    fetchCourseProgressSafely(slug),
  ]);
  if (loadId !== activeLoadId) {
    return;
  }
  course.value = courseResult;
  courseProgress.value = progressResult;

  const selected = selectInitialLessonFromCourse(courseResult, progressResult);
  if (selected === null) {
    lesson.value = null;
    pageErrorKind.value = 'not-found';
    pageErrorMessage.value = 'Nenhuma aula publicada disponível neste curso.';
    return;
  }

  const lessonResult = await getLessonBySlug.execute(selected.slug);
  if (loadId !== activeLoadId) {
    return;
  }
  lesson.value = lessonResult;
  initialSeekSeconds.value = resolveInitialSeek(lessonResult, progressResult);
  contentMode.value = resolveInitialContentMode(lessonResult);
}

async function loadByLessonSlug(slug: string, loadId: number): Promise<void> {
  const lessonResult = await getLessonBySlug.execute(slug);
  if (loadId !== activeLoadId) {
    return;
  }
  lesson.value = lessonResult;
  contentMode.value = resolveInitialContentMode(lessonResult);

  try {
    const coursesResult = await getCourses.execute();
    if (loadId !== activeLoadId) {
      return;
    }
    const matchingCourse = coursesResult.courses.find((item) => item.id === lessonResult.courseId);
    if (matchingCourse === undefined) {
      return;
    }
    const [courseDetails, progressResult] = await Promise.all([
      getCourseBySlug.execute(matchingCourse.slug),
      fetchCourseProgressSafely(matchingCourse.slug),
    ]);
    if (loadId !== activeLoadId) {
      return;
    }
    course.value = courseDetails;
    courseProgress.value = progressResult;
    initialSeekSeconds.value = resolveInitialSeek(lessonResult, progressResult);
  } catch {
    return;
  }
}

async function loadPageWorkspace(): Promise<void> {
  const loadId = ++activeLoadId;
  isLoadingPage.value = true;
  pageErrorKind.value = null;
  pageErrorMessage.value = null;
  completionErrorMessage.value = null;
  course.value = null;
  lesson.value = null;
  courseProgress.value = null;
  localCompletionOverrides.value = {};
  initialSeekSeconds.value = 0;

  const lessonSlug = routeLessonSlug.value;
  const courseSlug = routeCourseSlug.value;

  if (lessonSlug === null && courseSlug === null) {
    isLoadingPage.value = false;
    pageErrorKind.value = 'not-found';
    pageErrorMessage.value = 'Aula não encontrada.';
    return;
  }

  try {
    if (lessonSlug !== null) {
      await loadByLessonSlug(lessonSlug, loadId);
    } else if (courseSlug !== null) {
      await loadByCourseSlug(courseSlug, loadId);
    }
  } catch (error: unknown) {
    if (loadId !== activeLoadId) {
      return;
    }
    const classified = classifyError(error);
    pageErrorKind.value = classified.kind;
    pageErrorMessage.value = classified.message;
  } finally {
    if (loadId === activeLoadId) {
      isLoadingPage.value = false;
    }
  }
}

async function navigateToLesson(slug: string): Promise<void> {
  await router.push(`/aulas/${encodeURIComponent(slug)}`);
}

function goToPreviousLesson(): void {
  if (previousLesson.value !== null) {
    void navigateToLesson(previousLesson.value.slug);
  }
}

function goToNextLesson(): void {
  if (nextLesson.value !== null) {
    void navigateToLesson(nextLesson.value.slug);
  }
}

async function handleProgressUpdate(seconds: number): Promise<void> {
  const current = lesson.value;
  if (current === null || !Number.isFinite(seconds) || seconds < 0) {
    return;
  }
  try {
    await patchLessonProgress.execute(current.id, {
      watched_seconds: Math.floor(seconds),
    });
  } catch {
    return;
  }
}

async function toggleLessonCompletion(): Promise<void> {
  const current = lesson.value;
  if (current === null || isCompletionPending.value) {
    return;
  }
  completionErrorMessage.value = null;
  try {
    const result = isCurrentLessonCompleted.value
      ? await deleteLessonComplete.execute(current.id)
      : await postLessonComplete.execute(current.id);
    localCompletionOverrides.value = {
      ...localCompletionOverrides.value,
      [current.id]: result.completed,
    };
  } catch (error: unknown) {
    completionErrorMessage.value = isApiClientError(error)
      ? error.message
      : 'Não foi possível atualizar o progresso da aula.';
  }
}

watch(
  () => [routeLessonSlug.value, routeCourseSlug.value] as const,
  () => {
    void loadPageWorkspace();
  },
  { immediate: true },
);
</script>

<template>
  <div class="p-lesson">
    <div class="p-lesson__shell">
      <AppHeader
        :title="course?.name ?? 'Curso'"
        :subtitle="lesson?.title ?? ''"
        active-route="lesson"
        :is-authenticated="authSession.isAuthenticated.value"
        :username="authSession.user.value?.username ?? null"
        :avatar-src="authSession.user.value?.profile_picture ?? null"
      />

      <main class="p-lesson__main">
        <section
          v-if="isLoadingPage"
          class="p-lesson__state-card is-loading"
          role="status"
          aria-live="polite"
        >
          <span class="p-lesson__spinner" aria-hidden="true" />
          <HeadingText as="h1" size="heading">Carregando aula...</HeadingText>
          <p class="p-lesson__state-description">
            Preparando o conteúdo e o seu progresso no curso.
          </p>
        </section>

        <section
          v-else-if="pageErrorKind === 'unauthorized' || pageErrorKind === 'forbidden'"
          class="p-lesson__state-card is-restricted"
          role="region"
          aria-label="Acesso restrito"
        >
          <HeadingText as="h1" size="heading">
            {{
              pageErrorKind === 'unauthorized'
                ? 'Entre para assistir a esta aula'
                : 'Conteúdo exclusivo para assinantes'
            }}
          </HeadingText>
          <p class="p-lesson__state-description">
            {{
              pageErrorKind === 'unauthorized'
                ? 'Faça login na sua conta ou assine um plano para desbloquear esta aula.'
                : 'Seu plano atual não inclui acesso a esta aula. Confira os planos disponíveis ou entre com outra conta.'
            }}
          </p>
          <div class="p-lesson__state-actions">
            <RouterLink to="/planos" class="p-lesson__cta is-primary">
              Ver planos
            </RouterLink>
            <RouterLink to="/entrar" class="p-lesson__cta is-secondary">
              Entrar
            </RouterLink>
          </div>
        </section>

        <section
          v-else-if="pageErrorKind === 'not-found'"
          class="p-lesson__state-card is-not-found"
          role="region"
          aria-label="Aula não encontrada"
        >
          <HeadingText as="h1" size="heading">Aula não encontrada</HeadingText>
          <p class="p-lesson__state-description">
            {{ pageErrorMessage ?? 'A aula solicitada não está disponível ou foi removida.' }}
          </p>
          <div class="p-lesson__state-actions">
            <RouterLink to="/cursos" class="p-lesson__cta is-primary">
              Voltar para cursos
            </RouterLink>
          </div>
        </section>

        <section
          v-else-if="pageErrorKind === 'generic'"
          class="p-lesson__state-card is-error"
          role="alert"
        >
          <HeadingText as="h1" size="heading">Erro ao carregar aula</HeadingText>
          <p class="p-lesson__state-description">
            {{ pageErrorMessage ?? 'Ocorreu um erro inesperado ao buscar os dados da aula.' }}
          </p>
          <div class="p-lesson__state-actions">
            <BaseButton label="Tentar novamente" variant="primary" @click="loadPageWorkspace" />
            <RouterLink to="/cursos" class="p-lesson__cta is-secondary">
              Voltar para cursos
            </RouterLink>
          </div>
        </section>

        <template v-else-if="lesson">
          <div class="p-lesson__toolbar">
            <div class="p-lesson__meta-bar">
              <DifficultyBadge :difficulty="lesson.difficulty" />
              <span v-if="readingDurationLabel" class="p-lesson__duration">
                {{ readingDurationLabel }}
              </span>
            </div>
            <ContentSwitch
              :model-value="contentMode"
              :has-video="hasVideo"
              @update:model-value="handleContentModeChange"
            />
          </div>

          <div
            v-if="contentMode === 'video'"
            class="p-lesson__video-workspace"
          >
            <div class="p-lesson__video-main">
              <VideoPlayer
                :src="videoSrc"
                :poster="resolveAssetUrl(course?.thumbnailUrl)"
                :initial-seek-seconds="initialSeekSeconds"
                :title="lesson.title"
                :video-status="lesson.videoStatus"
                @progress-update="handleProgressUpdate"
              />

              <div class="p-lesson__actions" role="toolbar" aria-label="Navegação e conclusão da aula">
                <BaseButton
                  variant="surface"
                  icon-position="left"
                  :disabled="previousLesson === null"
                  @click="goToPreviousLesson"
                >
                  <template #icon>
                    <ChevronLeft :size="16" color="currentColor" variant="fill" trigger="parent" />
                  </template>
                  anterior
                </BaseButton>

                <BaseButton
                  :variant="isCurrentLessonCompleted ? 'secondary' : 'primary'"
                  icon-position="left"
                  :pressed="isCurrentLessonCompleted"
                  :loading="isCompletionPending"
                  @click="toggleLessonCompletion"
                >
                  <template #icon>
                    <Check :size="16" color="currentColor" variant="fill" trigger="parent" />
                  </template>
                  {{ isCurrentLessonCompleted ? 'concluída' : 'marcar como concluído' }}
                </BaseButton>

                <BaseButton
                  variant="surface"
                  icon-position="right"
                  :disabled="nextLesson === null"
                  @click="goToNextLesson"
                >
                  <template #icon>
                    <ChevronRight :size="16" color="currentColor" variant="fill" trigger="parent" />
                  </template>
                  próximo
                </BaseButton>
              </div>

              <p v-if="completionErrorMessage" class="p-lesson__inline-error" role="alert">
                {{ completionErrorMessage }}
              </p>

              <section class="p-lesson__description-card">
                <div class="p-lesson__title-row">
                  <HeadingText as="h1" size="heading">{{ lesson.title }}</HeadingText>
                </div>
                <p class="p-lesson__description">{{ lesson.description }}</p>
              </section>
            </div>

            <aside class="p-lesson__sidebar" aria-label="Outras aulas do curso">
              <HeadingText as="h2" size="lead" class="p-lesson__sidebar-title">
                outras aulas
              </HeadingText>
              <div v-if="courseModules.length > 0" class="p-lesson__sidebar-modules">
                <CourseModuleGroup
                  v-for="mod in courseModules"
                  :key="mod.id"
                  :title="mod.title"
                  :lessons="mod.lessons"
                  layout="one-column"
                  :active-lesson-slug="lesson.slug"
                  @select-lesson="navigateToLesson"
                />
              </div>
              <p v-else class="p-lesson__empty-syllabus">
                Nenhuma outra aula disponível neste curso.
              </p>
            </aside>
          </div>

          <div
            v-else
            class="p-lesson__text-workspace"
          >
            <header class="p-lesson__text-header">
              <div class="p-lesson__text-title-row">
                <HeadingText as="h1" size="title">{{ lesson.title }}</HeadingText>
                <DifficultyBadge :difficulty="lesson.difficulty" />
              </div>

              <div class="p-lesson__text-description-group">
                <HeadingText as="h2" size="lead" weight="medium">
                  descrição da aula
                </HeadingText>
                <p class="p-lesson__description">{{ lesson.description }}</p>
              </div>
            </header>

            <figure v-if="coverImageSrc" class="p-lesson__cover-figure">
              <img
                :src="coverImageSrc"
                :alt="lesson.title"
                class="p-lesson__cover-image"
              />
            </figure>

            <section class="p-lesson__content-section">
              <HeadingText as="h2" size="heading">Conteúdo</HeadingText>

              <div
                v-if="lesson.contentBlocks.length > 0"
                class="p-lesson__content-blocks"
              >
                <article
                  v-for="(block, index) in lesson.contentBlocks"
                  :key="`${block.title}-${index}`"
                  class="p-lesson__content-block"
                >
                  <HeadingText as="h3" size="lead">{{ block.title }}</HeadingText>
                  <p class="p-lesson__block-body">{{ block.body }}</p>
                  <img
                    v-if="block.image"
                    :src="resolveAssetUrl(block.image) ?? block.image"
                    :alt="block.title"
                    class="p-lesson__block-image"
                  />
                  <QuoteBlock v-if="block.cite" :text="block.cite" />
                </article>
              </div>

              <p v-else class="p-lesson__empty-content">
                Esta aula ainda não possui conteúdo em texto cadastrado.
              </p>
            </section>

            <div class="p-lesson__actions" role="toolbar" aria-label="Navegação e conclusão da aula">
              <BaseButton
                variant="surface"
                icon-position="left"
                :disabled="previousLesson === null"
                @click="goToPreviousLesson"
              >
                <template #icon>
                  <ChevronLeft :size="16" color="currentColor" variant="fill" trigger="parent" />
                </template>
                anterior
              </BaseButton>

              <BaseButton
                :variant="isCurrentLessonCompleted ? 'secondary' : 'primary'"
                icon-position="left"
                :pressed="isCurrentLessonCompleted"
                :loading="isCompletionPending"
                @click="toggleLessonCompletion"
              >
                <template #icon>
                  <Check :size="16" color="currentColor" variant="fill" trigger="parent" />
                </template>
                {{ isCurrentLessonCompleted ? 'concluída' : 'marcar como concluído' }}
              </BaseButton>

              <BaseButton
                variant="surface"
                icon-position="right"
                :disabled="nextLesson === null"
                @click="goToNextLesson"
              >
                <template #icon>
                  <ChevronRight :size="16" color="currentColor" variant="fill" trigger="parent" />
                </template>
                próximo
              </BaseButton>
            </div>

            <p v-if="completionErrorMessage" class="p-lesson__inline-error" role="alert">
              {{ completionErrorMessage }}
            </p>

            <section v-if="courseModules.length > 0" class="p-lesson__syllabus-section">
              <HeadingText as="h2" size="heading">outras aulas</HeadingText>
              <div class="p-lesson__syllabus-modules">
                <CourseModuleGroup
                  v-for="mod in courseModules"
                  :key="mod.id"
                  :title="mod.title"
                  :lessons="mod.lessons"
                  layout="default"
                  :active-lesson-slug="lesson.slug"
                  @select-lesson="navigateToLesson"
                />
              </div>
            </section>
          </div>
        </template>
      </main>
    </div>
  </div>
</template>

<style scoped>
.p-lesson {
  min-height: 100vh;
  background-color: var(--surface-canvas);
  color: var(--text-primary);
  padding: var(--space-card) var(--space-card) var(--space-section);
}

.p-lesson__shell {
  width: 100%;
  max-width: 1360px;
  margin-inline: auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
}

.p-lesson__main {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
}

.p-lesson__toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-control);
}

.p-lesson__meta-bar {
  display: inline-flex;
  align-items: center;
  gap: var(--space-element);
}

.p-lesson__duration {
  color: var(--text-secondary);
  font-size: var(--text-size-caption);
  font-weight: 500;
}

.p-lesson__video-workspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 360px;
  gap: var(--space-feature);
  align-items: start;
}

.p-lesson__video-main {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
  min-width: 0;
}

.p-lesson__actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-element);
}

.p-lesson__description-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-element);
  padding: var(--space-card);
  border-radius: var(--radius-card);
  background-color: var(--surface-subtle);
}

.p-lesson__title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-control);
}

.p-lesson__description {
  color: var(--text-secondary);
  font-size: var(--text-size-body);
  line-height: var(--p-line-height-normal);
  white-space: pre-line;
}

.p-lesson__sidebar {
  display: flex;
  flex-direction: column;
  gap: var(--space-control);
  padding: var(--space-card);
  border-radius: var(--radius-card);
  background-color: var(--surface-subtle);
  min-width: 0;
}

.p-lesson__sidebar-modules {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
}

.p-lesson__empty-syllabus,
.p-lesson__empty-content {
  color: var(--text-secondary);
  font-size: var(--text-size-body);
}

.p-lesson__text-workspace {
  width: 100%;
  max-width: 960px;
  margin-inline: auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-feature);
}

.p-lesson__text-header {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
}

.p-lesson__text-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-control);
}

.p-lesson__text-description-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-compact);
}

.p-lesson__cover-figure {
  width: 100%;
  overflow: hidden;
  border-radius: var(--radius-card);
  background-color: var(--surface-muted);
}

.p-lesson__cover-image {
  display: block;
  width: 100%;
  max-height: 440px;
  object-fit: cover;
  border-radius: var(--radius-card);
}

.p-lesson__content-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
}

.p-lesson__content-blocks {
  display: flex;
  flex-direction: column;
  gap: var(--space-feature);
}

.p-lesson__content-block {
  display: flex;
  flex-direction: column;
  gap: var(--space-control);
}

.p-lesson__block-body {
  color: var(--text-primary);
  font-size: var(--text-size-body);
  line-height: var(--p-line-height-normal);
  white-space: pre-line;
}

.p-lesson__block-image {
  display: block;
  width: 100%;
  border-radius: var(--radius-card);
  object-fit: cover;
}

.p-lesson__syllabus-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
  padding-top: var(--space-card);
  border-top: var(--border-width-subtle) solid var(--border-subtle);
}

.p-lesson__syllabus-modules {
  display: flex;
  flex-direction: column;
  gap: var(--space-feature);
}

.p-lesson__state-card {
  width: 100%;
  max-width: 640px;
  margin: var(--space-section) auto;
  padding: var(--space-feature);
  border-radius: var(--radius-card);
  background-color: var(--surface-muted);
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-control);
}

.p-lesson__state-description {
  color: var(--text-secondary);
  font-size: var(--text-size-body);
  line-height: var(--p-line-height-normal);
}

.p-lesson__state-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-element);
}

.p-lesson__cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-control) var(--space-card);
  border-radius: var(--radius-control);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  font-weight: 500;
  line-height: var(--p-line-height-tight);
  text-decoration: none;
  transition:
    background-color var(--duration-micro) var(--ease-hover),
    transform var(--duration-micro) var(--ease-out-expo);
}

.p-lesson__cta.is-primary {
  background-color: var(--accent-primary);
  color: var(--text-on-accent);
}

.p-lesson__cta.is-secondary {
  background-color: var(--accent-soft);
  color: var(--text-accent);
}

.p-lesson__cta:hover {
  transform: translateY(-1px);
}

.p-lesson__inline-error {
  color: var(--status-danger);
  font-size: var(--text-size-caption);
  font-weight: 500;
}

.p-lesson__spinner {
  width: 32px;
  height: 32px;
  border: 3px solid var(--border-subtle);
  border-top-color: var(--accent-primary);
  border-radius: var(--radius-control);
  animation: p-lesson-spin 0.8s linear infinite;
}

@keyframes p-lesson-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 1024px) {
  .p-lesson__video-workspace {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 640px) {
  .p-lesson {
    padding: var(--space-control) var(--space-control) var(--space-feature);
  }
}
</style>
