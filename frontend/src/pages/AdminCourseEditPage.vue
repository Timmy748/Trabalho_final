<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  GripVertical,
  Pencil,
  Plus,
  Trash,
  X,
} from 'kubai-icons-vue/line';
import BaseButton from '@/components/atoms/BaseButton.vue';
import BaseInput from '@/components/atoms/BaseInput.vue';
import BaseTextarea from '@/components/atoms/BaseTextarea.vue';
import DifficultyBadge from '@/components/atoms/DifficultyBadge.vue';
import HeadingText from '@/components/atoms/HeadingText.vue';
import TagChip from '@/components/atoms/TagChip.vue';
import AdminShell from '@/components/molecules/AdminShell.vue';
import AvatarDropzone from '@/components/molecules/AvatarDropzone.vue';
import CourseSubTabs from '@/components/molecules/CourseSubTabs.vue';
import {
  resolveAssetUrl,
  useDeleteCategory,
  useDeleteCourse,
  useDeleteModule,
  useGetCategories,
  useGetCourseBySlug,
  useGetCourseModules,
  useGetCourses,
  usePatchCategory,
  usePatchCourse,
  usePatchCourseLessonsPublish,
  usePatchModule,
  usePatchModuleLessonsReorder,
  usePatchModulesReorder,
  usePostCategory,
  usePostCourseModule,
  usePostUploadImage,
} from '@/composables/api';
import {
  isApiClientError,
  type CategoryDto,
  type CourseDetailsDto,
  type CourseDto,
  type ModuleDto,
  type PublicCourseLessonDto,
} from '@/types/api';

type CourseSubTab = 'general' | 'categories' | 'modules';

interface EditableModule {
  id: number;
  title: string;
  order: number;
  lessons: PublicCourseLessonDto[];
}

interface FeedbackMessage {
  tone: 'success' | 'error';
  message: string;
}

const route = useRoute();
const router = useRouter();

const coursesOp = useGetCourses();
const courseBySlugOp = useGetCourseBySlug();
const courseModulesOp = useGetCourseModules();
const patchCourseOp = usePatchCourse();
const patchCourseLessonsPublishOp = usePatchCourseLessonsPublish();
const deleteCourseOp = useDeleteCourse();
const uploadImageOp = usePostUploadImage();

const categoriesOp = useGetCategories();
const postCategoryOp = usePostCategory();
const patchCategoryOp = usePatchCategory();
const deleteCategoryOp = useDeleteCategory();

const postCourseModuleOp = usePostCourseModule();
const patchModuleOp = usePatchModule();
const patchModulesReorderOp = usePatchModulesReorder();
const deleteModuleOp = useDeleteModule();
const patchModuleLessonsReorderOp = usePatchModuleLessonsReorder();

const activeSubTab = ref<CourseSubTab>('general');
const isHydrating = ref(true);
const loadError = ref<string | null>(null);
const courseRecord = ref<CourseDto | null>(null);
const modules = ref<EditableModule[]>([]);
const categories = ref<CategoryDto[]>([]);

const name = ref('');
const description = ref('');
const slug = ref('');
const thumbnailUrl = ref<string | null>(null);
const thumbnailPreviewDataUrl = ref<string | null>(null);
const thumbnailUploadError = ref<string | null>(null);
const selectedCategoryIds = ref<number[]>([]);

const nameError = ref<string | null>(null);
const descriptionError = ref<string | null>(null);
const generalFeedback = ref<FeedbackMessage | null>(null);
const confirmDeleteCourse = ref(false);

const newCategoryName = ref('');
const editingCategoryId = ref<number | null>(null);
const editingCategoryName = ref('');
const categoriesFeedback = ref<FeedbackMessage | null>(null);

const selectedModuleId = ref<number | null>(null);
const newModuleTitle = ref('');
const editingModuleTitle = ref('');
const moduleTitleError = ref<string | null>(null);
const modulesFeedback = ref<FeedbackMessage | null>(null);
const draggedModuleId = ref<number | null>(null);
const draggedLessonId = ref<number | null>(null);

const courseParam = computed(() => {
  const raw = route.params.courseId;
  if (typeof raw === 'string') {
    return raw;
  }
  if (Array.isArray(raw)) {
    return raw[0] ?? '';
  }
  return '';
});

const courseTitle = computed(() => courseRecord.value?.name ?? 'Editar curso');
const isUploadingThumbnail = computed(() => uploadImageOp.isLoading.value);
const isSavingGeneral = computed(() => patchCourseOp.isLoading.value);
const isPublishingLessons = computed(() => patchCourseLessonsPublishOp.isLoading.value);
const isDeletingCourse = computed(() => deleteCourseOp.isLoading.value);
const resolvedThumbnailPreview = computed(
  () => thumbnailPreviewDataUrl.value ?? resolveAssetUrl(thumbnailUrl.value),
);

const totalLessonsCount = computed(() =>
  modules.value.reduce((total, moduleItem) => total + moduleItem.lessons.length, 0),
);
const publishedLessonsCount = computed(() =>
  modules.value.reduce(
    (total, moduleItem) =>
      total + moduleItem.lessons.filter((lesson) => lesson.published).length,
    0,
  ),
);
const allLessonsPublished = computed(
  () => totalLessonsCount.value > 0 && publishedLessonsCount.value === totalLessonsCount.value,
);

const selectedModule = computed(
  () => modules.value.find((moduleItem) => moduleItem.id === selectedModuleId.value) ?? null,
);

function buildEditableModules(
  details: CourseDetailsDto | null,
  rawModules: readonly ModuleDto[] | null,
): EditableModule[] {
  const detailsModules = details?.modules ?? [];
  const lessonsByModuleId = new Map<number, PublicCourseLessonDto[]>();

  for (const mod of detailsModules) {
    lessonsByModuleId.set(
      mod.id,
      [...mod.lessons].sort((a, b) => a.order - b.order),
    );
  }

  if (rawModules !== null && rawModules.length > 0) {
    return [...rawModules]
      .sort((a, b) => a.order - b.order)
      .map((mod) => ({
        id: mod.id,
        title: mod.title,
        order: mod.order,
        lessons: lessonsByModuleId.get(mod.id) ?? [],
      }));
  }

  return [...detailsModules]
    .sort((a, b) => a.order - b.order)
    .map((mod) => ({
      id: mod.id,
      title: mod.title,
      order: mod.order,
      lessons: lessonsByModuleId.get(mod.id) ?? [],
    }));
}

function hydrateFromCourse(
  course: CourseDto,
  details: CourseDetailsDto | null,
  rawModules: readonly ModuleDto[] | null,
): void {
  courseRecord.value = course;
  name.value = details?.name ?? course.name;
  description.value = details?.description ?? course.description;
  slug.value = details?.slug ?? course.slug;
  thumbnailUrl.value = details?.thumbnailUrl ?? course.thumbnailUrl;
  thumbnailPreviewDataUrl.value = null;
  thumbnailUploadError.value = null;

  if (details !== null && details.categoryIds.length > 0) {
    selectedCategoryIds.value = [...details.categoryIds];
  } else if (details !== null && details.categories.length > 0) {
    selectedCategoryIds.value = details.categories.map((cat) => cat.id);
  } else {
    selectedCategoryIds.value = [...course.categoryIds];
  }

  modules.value = buildEditableModules(details, rawModules);
  if (
    selectedModuleId.value !== null &&
    !modules.value.some((mod) => mod.id === selectedModuleId.value)
  ) {
    selectedModuleId.value = null;
  }
}

async function loadCourseData(): Promise<void> {
  const param = courseParam.value.trim();
  if (!param) {
    loadError.value = 'Curso não encontrado.';
    isHydrating.value = false;
    return;
  }

  isHydrating.value = true;
  loadError.value = null;

  try {
    const [coursesResult, categoriesResult] = await Promise.allSettled([
      coursesOp.execute(),
      categoriesOp.execute(),
    ]);

    if (categoriesResult.status === 'fulfilled') {
      categories.value = [...categoriesResult.value.categories];
    }

    const listedCourses =
      coursesResult.status === 'fulfilled' ? coursesResult.value.courses : [];
    const matched = listedCourses.find(
      (item) => String(item.id) === param || item.slug === param,
    );

    const lookupSlug = matched?.slug ?? param;
    const [detailsResult, modulesResult] = await Promise.allSettled([
      courseBySlugOp.execute(lookupSlug),
      courseModulesOp.execute(lookupSlug),
    ]);

    const details = detailsResult.status === 'fulfilled' ? detailsResult.value : null;
    const rawModules =
      modulesResult.status === 'fulfilled' ? modulesResult.value.modules : null;

    if (matched !== undefined) {
      hydrateFromCourse(matched, details, rawModules);
      return;
    }

    if (details !== null) {
      hydrateFromCourse(details, details, rawModules);
      return;
    }

    loadError.value = 'Não foi possível carregar os dados do curso.';
  } catch (error: unknown) {
    loadError.value = isApiClientError(error)
      ? error.message
      : 'Não foi possível carregar os dados do curso.';
  } finally {
    isHydrating.value = false;
  }
}

watch(courseParam, (nextParam) => {
  if (!nextParam) {
    return;
  }
  const current = courseRecord.value;
  if (current && (current.slug === nextParam || String(current.id) === nextParam)) {
    return;
  }
  selectedModuleId.value = null;
  void loadCourseData();
});

watch(name, () => {
  if (nameError.value) {
    nameError.value = null;
  }
  if (generalFeedback.value) {
    generalFeedback.value = null;
  }
});

watch(description, () => {
  if (descriptionError.value) {
    descriptionError.value = null;
  }
  if (generalFeedback.value) {
    generalFeedback.value = null;
  }
});

watch(editingModuleTitle, () => {
  if (moduleTitleError.value) {
    moduleTitleError.value = null;
  }
});

async function handleThumbnailSelected(file: File): Promise<void> {
  thumbnailUploadError.value = null;
  generalFeedback.value = null;
  try {
    const uploaded = await uploadImageOp.execute(file);
    thumbnailUrl.value = uploaded.url;
  } catch (error: unknown) {
    thumbnailPreviewDataUrl.value = null;
    thumbnailUploadError.value = isApiClientError(error)
      ? error.message
      : 'Não foi possível enviar a capa do curso.';
  }
}

function handleThumbnailDataUrl(dataUrl: string): void {
  thumbnailPreviewDataUrl.value = dataUrl;
  thumbnailUploadError.value = null;
}

function handleBackToCourses(): void {
  void router.push('/admin/cursos');
}

async function handleSaveGeneral(): Promise<void> {
  const course = courseRecord.value;
  if (!course || isSavingGeneral.value || isUploadingThumbnail.value) {
    return;
  }

  const trimmedName = name.value.trim();
  const trimmedDescription = description.value.trim();
  const trimmedSlug = slug.value.trim();

  let hasValidationError = false;
  if (!trimmedName) {
    nameError.value = 'Informe o nome do curso.';
    hasValidationError = true;
  }
  if (!trimmedDescription) {
    descriptionError.value = 'Informe a descrição do curso.';
    hasValidationError = true;
  }
  if (hasValidationError) {
    return;
  }

  generalFeedback.value = null;

  try {
    const updated = await patchCourseOp.execute(course.id, {
      name: trimmedName,
      description: trimmedDescription,
      ...(trimmedSlug.length > 0 ? { slug: trimmedSlug } : {}),
      thumbnail_url: thumbnailUrl.value,
    });
    courseRecord.value = updated;
    name.value = updated.name;
    description.value = updated.description;
    slug.value = updated.slug;
    thumbnailUrl.value = updated.thumbnailUrl;
    thumbnailPreviewDataUrl.value = null;
    generalFeedback.value = {
      tone: 'success',
      message: 'Informações gerais do curso atualizadas.',
    };
  } catch (error: unknown) {
    generalFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível atualizar o curso.',
    };
  }
}

async function handlePublishAllLessons(published: boolean): Promise<void> {
  const course = courseRecord.value;
  if (!course || isPublishingLessons.value) {
    return;
  }

  generalFeedback.value = null;

  try {
    await patchCourseLessonsPublishOp.execute(course.id, { published });
    modules.value = modules.value.map((mod) => ({
      ...mod,
      lessons: mod.lessons.map((lesson) => ({
        ...lesson,
        published,
      })),
    }));
    generalFeedback.value = {
      tone: 'success',
      message: published
        ? 'Todas as aulas do curso foram publicadas.'
        : 'Todas as aulas do curso foram despublicadas.',
    };
  } catch (error: unknown) {
    generalFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível atualizar a publicação das aulas.',
    };
  }
}

async function handleConfirmDeleteCourse(): Promise<void> {
  const course = courseRecord.value;
  if (!course || isDeletingCourse.value) {
    return;
  }

  try {
    await deleteCourseOp.execute(course.id);
    await router.push('/admin/cursos');
  } catch (error: unknown) {
    confirmDeleteCourse.value = false;
    generalFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível excluir o curso.',
    };
  }
}

function toggleCategorySelection(categoryId: number): void {
  categoriesFeedback.value = null;
  if (selectedCategoryIds.value.includes(categoryId)) {
    selectedCategoryIds.value = selectedCategoryIds.value.filter((id) => id !== categoryId);
    return;
  }
  selectedCategoryIds.value = [...selectedCategoryIds.value, categoryId];
}

async function handleSaveCategories(): Promise<void> {
  const course = courseRecord.value;
  if (!course || patchCourseOp.isLoading.value) {
    return;
  }

  categoriesFeedback.value = null;

  try {
    const updated = await patchCourseOp.execute(course.id, {
      category_ids: selectedCategoryIds.value,
    });
    courseRecord.value = updated;
    selectedCategoryIds.value = [...updated.categoryIds];
    categoriesFeedback.value = {
      tone: 'success',
      message: 'Categorias do curso atualizadas.',
    };
  } catch (error: unknown) {
    categoriesFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível atualizar as categorias do curso.',
    };
  }
}

async function handleCreateCategory(): Promise<void> {
  const trimmed = newCategoryName.value.trim();
  if (!trimmed || postCategoryOp.isLoading.value) {
    return;
  }

  categoriesFeedback.value = null;

  try {
    const created = await postCategoryOp.execute({ name: trimmed });
    categories.value = [...categories.value, created];
    newCategoryName.value = '';
    categoriesFeedback.value = {
      tone: 'success',
      message: `Categoria "${created.name}" criada.`,
    };
  } catch (error: unknown) {
    categoriesFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível criar a categoria.',
    };
  }
}

function startEditCategory(category: CategoryDto): void {
  editingCategoryId.value = category.id;
  editingCategoryName.value = category.name;
  categoriesFeedback.value = null;
}

function cancelEditCategory(): void {
  editingCategoryId.value = null;
  editingCategoryName.value = '';
}

async function handleSaveCategoryRename(categoryId: number): Promise<void> {
  const trimmed = editingCategoryName.value.trim();
  if (!trimmed || patchCategoryOp.isLoading.value) {
    return;
  }

  categoriesFeedback.value = null;

  try {
    const updated = await patchCategoryOp.execute(categoryId, { name: trimmed });
    categories.value = categories.value.map((item) =>
      item.id === categoryId ? updated : item,
    );
    editingCategoryId.value = null;
    editingCategoryName.value = '';
    categoriesFeedback.value = {
      tone: 'success',
      message: 'Categoria atualizada.',
    };
  } catch (error: unknown) {
    categoriesFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível renomear a categoria.',
    };
  }
}

async function handleDeleteCategory(categoryId: number): Promise<void> {
  if (deleteCategoryOp.isLoading.value) {
    return;
  }

  categoriesFeedback.value = null;

  try {
    await deleteCategoryOp.execute(categoryId);
    categories.value = categories.value.filter((item) => item.id !== categoryId);
    selectedCategoryIds.value = selectedCategoryIds.value.filter((id) => id !== categoryId);
    if (editingCategoryId.value === categoryId) {
      cancelEditCategory();
    }
    categoriesFeedback.value = {
      tone: 'success',
      message: 'Categoria removida.',
    };
  } catch (error: unknown) {
    categoriesFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível remover a categoria.',
    };
  }
}

async function handleCreateModule(): Promise<void> {
  const course = courseRecord.value;
  const trimmed = newModuleTitle.value.trim();
  if (!course || !trimmed || postCourseModuleOp.isLoading.value) {
    return;
  }

  modulesFeedback.value = null;

  try {
    const created = await postCourseModuleOp.execute(course.id, { title: trimmed });
    modules.value = [
      ...modules.value,
      {
        id: created.id,
        title: created.title,
        order: created.order,
        lessons: [],
      },
    ];
    newModuleTitle.value = '';
    modulesFeedback.value = {
      tone: 'success',
      message: `Módulo "${created.title}" adicionado.`,
    };
  } catch (error: unknown) {
    modulesFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível adicionar o módulo.',
    };
  }
}

function openModuleDetail(mod: EditableModule): void {
  selectedModuleId.value = mod.id;
  editingModuleTitle.value = mod.title;
  moduleTitleError.value = null;
  modulesFeedback.value = null;
}

function closeModuleDetail(): void {
  selectedModuleId.value = null;
  moduleTitleError.value = null;
  modulesFeedback.value = null;
}

async function handleSaveModule(): Promise<void> {
  const currentModule = selectedModule.value;
  if (!currentModule || patchModuleOp.isLoading.value) {
    return;
  }

  const trimmed = editingModuleTitle.value.trim();
  if (!trimmed) {
    moduleTitleError.value = 'Informe o nome do módulo.';
    return;
  }

  modulesFeedback.value = null;

  try {
    const updated = await patchModuleOp.execute(currentModule.id, { title: trimmed });
    modules.value = modules.value.map((mod) =>
      mod.id === currentModule.id ? { ...mod, title: updated.title } : mod,
    );
    editingModuleTitle.value = updated.title;
    modulesFeedback.value = {
      tone: 'success',
      message: 'Módulo atualizado com sucesso.',
    };
  } catch (error: unknown) {
    modulesFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível atualizar o módulo.',
    };
  }
}

async function handleDeleteModule(moduleId: number): Promise<void> {
  if (deleteModuleOp.isLoading.value) {
    return;
  }

  modulesFeedback.value = null;

  try {
    await deleteModuleOp.execute(moduleId);
    modules.value = modules.value.filter((mod) => mod.id !== moduleId);
    if (selectedModuleId.value === moduleId) {
      selectedModuleId.value = null;
    }
    modulesFeedback.value = {
      tone: 'success',
      message: 'Módulo removido.',
    };
  } catch (error: unknown) {
    modulesFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível remover o módulo.',
    };
  }
}

function moveItemInArray<T>(items: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return [...items];
  }
  const copy = [...items];
  const [moved] = copy.splice(fromIndex, 1);
  if (moved !== undefined) {
    copy.splice(toIndex, 0, moved);
  }
  return copy;
}

async function applyModuleOrder(nextModules: EditableModule[]): Promise<void> {
  const course = courseRecord.value;
  if (!course || patchModulesReorderOp.isLoading.value) {
    return;
  }

  const previous = modules.value;
  modules.value = nextModules.map((mod, index) => ({
    ...mod,
    order: index,
  }));
  modulesFeedback.value = null;

  try {
    const result = await patchModulesReorderOp.execute(course.id, {
      module_ids: nextModules.map((mod) => mod.id),
    });
    const lessonsById = new Map(previous.map((mod) => [mod.id, mod.lessons] as const));
    modules.value = [...result.modules]
      .sort((a, b) => a.order - b.order)
      .map((mod) => ({
        id: mod.id,
        title: mod.title,
        order: mod.order,
        lessons: lessonsById.get(mod.id) ?? [],
      }));
  } catch (error: unknown) {
    modules.value = previous;
    modulesFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível reordenar os módulos.',
    };
  }
}

function handleModuleDragStart(moduleId: number, event: DragEvent): void {
  draggedModuleId.value = moduleId;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(moduleId));
  }
}

function handleModuleDrop(targetModuleId: number): void {
  const sourceId = draggedModuleId.value;
  draggedModuleId.value = null;
  if (sourceId === null || sourceId === targetModuleId) {
    return;
  }
  const fromIndex = modules.value.findIndex((mod) => mod.id === sourceId);
  const toIndex = modules.value.findIndex((mod) => mod.id === targetModuleId);
  if (fromIndex === -1 || toIndex === -1) {
    return;
  }
  void applyModuleOrder(moveItemInArray(modules.value, fromIndex, toIndex));
}

function handleMoveModule(index: number, delta: -1 | 1): void {
  const targetIndex = index + delta;
  if (targetIndex < 0 || targetIndex >= modules.value.length) {
    return;
  }
  void applyModuleOrder(moveItemInArray(modules.value, index, targetIndex));
}

async function applyLessonOrder(
  moduleId: number,
  nextLessons: PublicCourseLessonDto[],
): Promise<void> {
  if (patchModuleLessonsReorderOp.isLoading.value) {
    return;
  }

  const targetModule = modules.value.find((mod) => mod.id === moduleId);
  if (!targetModule) {
    return;
  }

  const previousLessons = targetModule.lessons;
  modules.value = modules.value.map((mod) =>
    mod.id === moduleId
      ? {
          ...mod,
          lessons: nextLessons.map((lesson, index) => ({
            ...lesson,
            order: index,
          })),
        }
      : mod,
  );
  modulesFeedback.value = null;

  try {
    const result = await patchModuleLessonsReorderOp.execute(moduleId, {
      lesson_ids: nextLessons.map((lesson) => lesson.id),
    });
    const prevById = new Map(previousLessons.map((lesson) => [lesson.id, lesson] as const));
    modules.value = modules.value.map((mod) =>
      mod.id === moduleId
        ? {
            ...mod,
            lessons: [...result.lessons]
              .sort((a, b) => a.order - b.order)
              .map((lesson) => {
                const prev = prevById.get(lesson.id);
                return {
                  id: lesson.id,
                  title: lesson.title,
                  slug: lesson.slug,
                  description: lesson.description,
                  difficulty: lesson.difficulty,
                  videoStatus: lesson.videoStatus ?? prev?.videoStatus ?? null,
                  videoDuration: lesson.videoDuration ?? prev?.videoDuration ?? null,
                  readingDuration: lesson.readingDuration,
                  isFree: lesson.isFree,
                  published: lesson.published,
                  order: lesson.order,
                };
              }),
          }
        : mod,
    );
  } catch (error: unknown) {
    modules.value = modules.value.map((mod) =>
      mod.id === moduleId ? { ...mod, lessons: previousLessons } : mod,
    );
    modulesFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível reordenar as aulas.',
    };
  }
}

function handleLessonDragStart(lessonId: number, event: DragEvent): void {
  draggedLessonId.value = lessonId;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(lessonId));
  }
}

function handleLessonDrop(moduleId: number, targetLessonId: number): void {
  const sourceId = draggedLessonId.value;
  draggedLessonId.value = null;
  if (sourceId === null || sourceId === targetLessonId) {
    return;
  }
  const targetModule = modules.value.find((mod) => mod.id === moduleId);
  if (!targetModule) {
    return;
  }
  const fromIndex = targetModule.lessons.findIndex((lesson) => lesson.id === sourceId);
  const toIndex = targetModule.lessons.findIndex((lesson) => lesson.id === targetLessonId);
  if (fromIndex === -1 || toIndex === -1) {
    return;
  }
  void applyLessonOrder(
    moduleId,
    moveItemInArray(targetModule.lessons, fromIndex, toIndex),
  );
}

function handleMoveLesson(moduleId: number, index: number, delta: -1 | 1): void {
  const targetModule = modules.value.find((mod) => mod.id === moduleId);
  if (!targetModule) {
    return;
  }
  const targetIndex = index + delta;
  if (targetIndex < 0 || targetIndex >= targetModule.lessons.length) {
    return;
  }
  void applyLessonOrder(
    moduleId,
    moveItemInArray(targetModule.lessons, index, targetIndex),
  );
}

function handleCreateLesson(moduleId: number): void {
  void router.push(`/admin/modulos/${moduleId}/aulas/nova`);
}

function handleEditLesson(lessonSlug: string): void {
  void router.push(`/admin/aulas/${encodeURIComponent(lessonSlug)}`);
}

onMounted(() => {
  void loadCourseData();
});
</script>

<template>
  <AdminShell active-tab="courses">
    <div class="p-admin-course-edit">
      <header class="p-admin-course-edit__header">
        <HeadingText as="h1" size="heading">{{ courseTitle }}</HeadingText>
        <CourseSubTabs v-model="activeSubTab" />
      </header>

      <div
        v-if="isHydrating"
        class="p-admin-course-edit__loading"
        role="status"
      >
        Carregando dados do curso...
      </div>

      <div
        v-else-if="loadError"
        class="p-admin-course-edit__feedback p-admin-course-edit__feedback--error"
        role="alert"
      >
        <span>{{ loadError }}</span>
        <BaseButton variant="secondary" label="voltar" @click="handleBackToCourses" />
      </div>

      <template v-else-if="courseRecord">
        <section
          v-if="activeSubTab === 'general'"
          class="p-admin-course-edit__section"
          aria-label="Informações gerais do curso"
        >
          <form class="p-admin-course-edit__form" @submit.prevent="handleSaveGeneral">
            <AvatarDropzone
              label="thumb"
              prompt-text="Arraste ou selecione a capa do curso"
              :preview-url="resolvedThumbnailPreview"
              :loading="isUploadingThumbnail"
              :error-message="thumbnailUploadError"
              @file-selected="handleThumbnailSelected"
              @data-url-ready="handleThumbnailDataUrl"
            />

            <BaseInput
              v-model="name"
              label="nome"
              placeholder="Nome do curso"
              :error="nameError"
            />

            <BaseTextarea
              v-model="description"
              label="descricao"
              placeholder="Descrição do curso"
              :rows="5"
              :error="descriptionError"
            />

            <BaseInput
              v-model="slug"
              label="slug"
              placeholder="slug-do-curso"
            />

            <div class="p-admin-course-edit__actions-card">
              <div class="p-admin-course-edit__actions-bar">
                <span class="p-admin-course-edit__actions-summary">
                  {{ publishedLessonsCount }} de {{ totalLessonsCount }} aulas publicadas
                </span>

                <div class="p-admin-course-edit__actions-buttons">
                  <BaseButton
                    variant="secondary"
                    :label="allLessonsPublished ? 'despublicar todas as aulas' : 'publicar todas as aulas'"
                    :loading="isPublishingLessons"
                    @click="handlePublishAllLessons(!allLessonsPublished)"
                  />

                  <BaseButton
                    v-if="!confirmDeleteCourse"
                    variant="tertiary"
                    class="p-admin-course-edit__danger-btn"
                    icon-position="left"
                    label="deletar curso"
                    @click="confirmDeleteCourse = true"
                  >
                    <template #icon>
                      <Trash :size="16" color="currentColor" variant="fill" trigger="parent" />
                    </template>
                  </BaseButton>
                </div>
              </div>

              <div v-if="confirmDeleteCourse" class="p-admin-course-edit__confirm-delete" role="alertdialog">
                <span>Confirmar exclusão do curso?</span>
                <BaseButton
                  variant="tertiary"
                  label="cancelar"
                  @click="confirmDeleteCourse = false"
                />
                <BaseButton
                  variant="primary"
                  class="p-admin-course-edit__danger-confirm-btn"
                  label="confirmar exclusão"
                  :loading="isDeletingCourse"
                  @click="handleConfirmDeleteCourse"
                />
              </div>
            </div>

            <p
              v-if="generalFeedback"
              class="p-admin-course-edit__feedback"
              :class="`p-admin-course-edit__feedback--${generalFeedback.tone}`"
              :role="generalFeedback.tone === 'error' ? 'alert' : 'status'"
            >
              {{ generalFeedback.message }}
            </p>

            <footer class="p-admin-course-edit__footer">
              <BaseButton
                variant="tertiary"
                icon-position="left"
                label="voltar"
                @click="handleBackToCourses"
              >
                <template #icon>
                  <ChevronLeft :size="16" color="currentColor" variant="fill" trigger="parent" />
                </template>
              </BaseButton>

              <BaseButton
                type="submit"
                variant="primary"
                label="salvar"
                :loading="isSavingGeneral"
                :disabled="isUploadingThumbnail"
              >
                <template #icon>
                  <Check :size="16" color="currentColor" variant="fill" trigger="parent" />
                </template>
              </BaseButton>
            </footer>
          </form>
        </section>

        <section
          v-else-if="activeSubTab === 'categories'"
          class="p-admin-course-edit__section p-admin-course-edit__categories-layout"
          aria-label="Categorias do curso"
        >
          <div class="p-admin-course-edit__card">
            <HeadingText as="h2" size="lead">Categorias do curso</HeadingText>
            <div class="p-admin-course-edit__category-pills">
              <TagChip
                v-for="category in categories"
                :key="category.id"
                :label="category.name"
                :interactive="true"
                :active="selectedCategoryIds.includes(category.id)"
                @click="toggleCategorySelection(category.id)"
              />
            </div>

            <footer class="p-admin-course-edit__footer">
              <BaseButton
                variant="tertiary"
                icon-position="left"
                label="voltar"
                @click="handleBackToCourses"
              >
                <template #icon>
                  <ChevronLeft :size="16" color="currentColor" variant="fill" trigger="parent" />
                </template>
              </BaseButton>

              <BaseButton
                variant="primary"
                label="salvar"
                :loading="patchCourseOp.isLoading.value"
                @click="handleSaveCategories"
              >
                <template #icon>
                  <Check :size="16" color="currentColor" variant="fill" trigger="parent" />
                </template>
              </BaseButton>
            </footer>
          </div>

          <div class="p-admin-course-edit__card">
            <HeadingText as="h2" size="lead">Gerenciar categorias</HeadingText>

            <form
              class="p-admin-course-edit__inline-form"
              @submit.prevent="handleCreateCategory"
            >
              <BaseInput
                v-model="newCategoryName"
                label="nova categoria"
                placeholder="Nome da categoria"
                class="p-admin-course-edit__inline-input"
              />
              <BaseButton
                type="submit"
                variant="primary"
                icon-position="left"
                label="adicionar categoria"
                :loading="postCategoryOp.isLoading.value"
              >
                <template #icon>
                  <Plus :size="16" color="currentColor" variant="fill" trigger="parent" />
                </template>
              </BaseButton>
            </form>

            <ul class="p-admin-course-edit__list">
              <li
                v-for="category in categories"
                :key="category.id"
                class="p-admin-course-edit__list-item"
              >
                <template v-if="editingCategoryId === category.id">
                  <BaseInput
                    v-model="editingCategoryName"
                    placeholder="Nome da categoria"
                    class="p-admin-course-edit__inline-input"
                  />
                  <div class="p-admin-course-edit__row-actions">
                    <BaseButton
                      variant="primary"
                      class="p-admin-course-edit__icon-btn"
                      aria-label="Salvar categoria"
                      :loading="patchCategoryOp.isLoading.value"
                      @click="handleSaveCategoryRename(category.id)"
                    >
                      <template #icon>
                        <Check :size="16" color="currentColor" variant="fill" trigger="parent" />
                      </template>
                    </BaseButton>
                    <BaseButton
                      variant="tertiary"
                      class="p-admin-course-edit__icon-btn"
                      aria-label="Cancelar edição"
                      @click="cancelEditCategory"
                    >
                      <template #icon>
                        <X :size="16" color="currentColor" variant="fill" trigger="parent" />
                      </template>
                    </BaseButton>
                  </div>
                </template>
                <template v-else>
                  <span class="p-admin-course-edit__item-title">{{ category.name }}</span>
                  <div class="p-admin-course-edit__row-actions">
                    <BaseButton
                      variant="tertiary"
                      class="p-admin-course-edit__icon-btn"
                      :aria-label="`Editar categoria ${category.name}`"
                      @click="startEditCategory(category)"
                    >
                      <template #icon>
                        <Pencil :size="16" color="currentColor" variant="fill" trigger="parent" />
                      </template>
                    </BaseButton>
                    <BaseButton
                      variant="tertiary"
                      class="p-admin-course-edit__icon-btn"
                      :aria-label="`Excluir categoria ${category.name}`"
                      :loading="deleteCategoryOp.isLoading.value"
                      @click="handleDeleteCategory(category.id)"
                    >
                      <template #icon>
                        <Trash :size="16" color="currentColor" variant="fill" trigger="parent" />
                      </template>
                    </BaseButton>
                  </div>
                </template>
              </li>
            </ul>
          </div>

          <p
            v-if="categoriesFeedback"
            class="p-admin-course-edit__feedback"
            :class="`p-admin-course-edit__feedback--${categoriesFeedback.tone}`"
            :role="categoriesFeedback.tone === 'error' ? 'alert' : 'status'"
          >
            {{ categoriesFeedback.message }}
          </p>
        </section>

        <section
          v-else-if="activeSubTab === 'modules'"
          class="p-admin-course-edit__section"
          aria-label="Módulos do curso"
        >
          <div v-if="selectedModule === null" class="p-admin-course-edit__modules-list-view">
            <ul v-if="modules.length > 0" class="p-admin-course-edit__list">
              <li
                v-for="(mod, index) in modules"
                :key="mod.id"
                class="p-admin-course-edit__module-card"
                draggable="true"
                @dragstart="handleModuleDragStart(mod.id, $event)"
                @dragover.prevent
                @drop="handleModuleDrop(mod.id)"
              >
                <div class="p-admin-course-edit__module-main">
                  <span
                    class="p-admin-course-edit__grip"
                    data-kubai-trigger
                    aria-hidden="true"
                  >
                    <GripVertical :size="16" color="currentColor" variant="fill" trigger="parent" />
                  </span>
                  <div class="p-admin-course-edit__reorder-controls">
                    <BaseButton
                      variant="surface"
                      class="p-admin-course-edit__icon-btn"
                      :disabled="index === 0"
                      :aria-label="`Mover módulo ${mod.title} para cima`"
                      @click="handleMoveModule(index, -1)"
                    >
                      <template #icon>
                        <ChevronUp :size="16" color="currentColor" variant="fill" trigger="parent" />
                      </template>
                    </BaseButton>
                    <BaseButton
                      variant="surface"
                      class="p-admin-course-edit__icon-btn"
                      :disabled="index === modules.length - 1"
                      :aria-label="`Mover módulo ${mod.title} para baixo`"
                      @click="handleMoveModule(index, 1)"
                    >
                      <template #icon>
                        <ChevronDown :size="16" color="currentColor" variant="fill" trigger="parent" />
                      </template>
                    </BaseButton>
                  </div>
                  <div class="p-admin-course-edit__module-info">
                    <span class="p-admin-course-edit__item-title">{{ mod.title }}</span>
                    <span class="p-admin-course-edit__item-meta">
                      {{ mod.lessons.length }} {{ mod.lessons.length === 1 ? 'aula' : 'aulas' }}
                    </span>
                  </div>
                </div>

                <div class="p-admin-course-edit__row-actions">
                  <BaseButton
                    variant="tertiary"
                    class="p-admin-course-edit__icon-btn"
                    :aria-label="`Editar módulo ${mod.title}`"
                    @click="openModuleDetail(mod)"
                  >
                    <template #icon>
                      <Pencil :size="16" color="currentColor" variant="fill" trigger="parent" />
                    </template>
                  </BaseButton>
                  <BaseButton
                    variant="tertiary"
                    class="p-admin-course-edit__icon-btn"
                    :aria-label="`Excluir módulo ${mod.title}`"
                    :loading="deleteModuleOp.isLoading.value"
                    @click="handleDeleteModule(mod.id)"
                  >
                    <template #icon>
                      <Trash :size="16" color="currentColor" variant="fill" trigger="parent" />
                    </template>
                  </BaseButton>
                </div>
              </li>
            </ul>

            <p v-else class="p-admin-course-edit__empty-text">
              Nenhum módulo cadastrado neste curso.
            </p>

            <form
              class="p-admin-course-edit__inline-form"
              @submit.prevent="handleCreateModule"
            >
              <BaseInput
                v-model="newModuleTitle"
                label="novo módulo"
                placeholder="Nome do módulo"
                class="p-admin-course-edit__inline-input"
              />
              <BaseButton
                type="submit"
                variant="primary"
                icon-position="left"
                label="adicionar modulo"
                :loading="postCourseModuleOp.isLoading.value"
              >
                <template #icon>
                  <Plus :size="16" color="currentColor" variant="fill" trigger="parent" />
                </template>
              </BaseButton>
            </form>
          </div>

          <div v-else class="p-admin-course-edit__module-split">
            <form
              class="p-admin-course-edit__module-info-col"
              @submit.prevent="handleSaveModule"
            >
              <HeadingText as="h2" size="lead">informacoes do modulo</HeadingText>

              <BaseInput
                v-model="editingModuleTitle"
                label="nome"
                placeholder="Nome do módulo"
                :error="moduleTitleError"
              />

              <footer class="p-admin-course-edit__footer">
                <BaseButton
                  variant="tertiary"
                  icon-position="left"
                  label="voltar"
                  @click="closeModuleDetail"
                >
                  <template #icon>
                    <ChevronLeft :size="16" color="currentColor" variant="fill" trigger="parent" />
                  </template>
                </BaseButton>

                <BaseButton
                  type="submit"
                  variant="primary"
                  label="salvar"
                  :loading="patchModuleOp.isLoading.value"
                >
                  <template #icon>
                    <Check :size="16" color="currentColor" variant="fill" trigger="parent" />
                  </template>
                </BaseButton>
              </footer>
            </form>

            <div class="p-admin-course-edit__lessons-col">
              <header class="p-admin-course-edit__lessons-header">
                <HeadingText as="h2" size="heading">Aulas</HeadingText>
                <BaseButton
                  variant="primary"
                  icon-position="left"
                  label="adicionar"
                  @click="handleCreateLesson(selectedModule.id)"
                >
                  <template #icon>
                    <Plus :size="16" color="currentColor" variant="fill" trigger="parent" />
                  </template>
                </BaseButton>
              </header>

              <ul
                v-if="selectedModule.lessons.length > 0"
                class="p-admin-course-edit__list"
              >
                <li
                  v-for="(lesson, lessonIndex) in selectedModule.lessons"
                  :key="lesson.id"
                  class="p-admin-course-edit__lesson-row"
                  draggable="true"
                  @dragstart="handleLessonDragStart(lesson.id, $event)"
                  @dragover.prevent
                  @drop="handleLessonDrop(selectedModule.id, lesson.id)"
                >
                  <div class="p-admin-course-edit__lesson-main">
                    <span
                      class="p-admin-course-edit__grip"
                      data-kubai-trigger
                      aria-hidden="true"
                    >
                      <GripVertical :size="16" color="currentColor" variant="fill" trigger="parent" />
                    </span>
                    <div class="p-admin-course-edit__reorder-controls">
                      <BaseButton
                        variant="surface"
                        class="p-admin-course-edit__icon-btn"
                        :disabled="lessonIndex === 0"
                        :aria-label="`Mover aula ${lesson.title} para cima`"
                        @click="handleMoveLesson(selectedModule.id, lessonIndex, -1)"
                      >
                        <template #icon>
                          <ChevronUp :size="16" color="currentColor" variant="fill" trigger="parent" />
                        </template>
                      </BaseButton>
                      <BaseButton
                        variant="surface"
                        class="p-admin-course-edit__icon-btn"
                        :disabled="lessonIndex === selectedModule.lessons.length - 1"
                        :aria-label="`Mover aula ${lesson.title} para baixo`"
                        @click="handleMoveLesson(selectedModule.id, lessonIndex, 1)"
                      >
                        <template #icon>
                          <ChevronDown :size="16" color="currentColor" variant="fill" trigger="parent" />
                        </template>
                      </BaseButton>
                    </div>
                    <span class="p-admin-course-edit__item-title">{{ lesson.title }}</span>
                  </div>

                  <div class="p-admin-course-edit__lesson-meta">
                    <DifficultyBadge :difficulty="lesson.difficulty" />
                    <span
                      class="p-admin-course-edit__status-pill"
                      :class="lesson.published ? 'is-published' : 'is-draft'"
                    >
                      {{ lesson.published ? 'publicada' : 'rascunho' }}
                    </span>
                    <BaseButton
                      variant="tertiary"
                      class="p-admin-course-edit__icon-btn"
                      :aria-label="`Editar aula ${lesson.title}`"
                      @click="handleEditLesson(lesson.slug)"
                    >
                      <template #icon>
                        <Pencil :size="16" color="currentColor" variant="fill" trigger="parent" />
                      </template>
                    </BaseButton>
                  </div>
                </li>
              </ul>

              <p v-else class="p-admin-course-edit__empty-text">
                Nenhuma aula cadastrada neste módulo.
              </p>
            </div>
          </div>

          <p
            v-if="modulesFeedback"
            class="p-admin-course-edit__feedback"
            :class="`p-admin-course-edit__feedback--${modulesFeedback.tone}`"
            :role="modulesFeedback.tone === 'error' ? 'alert' : 'status'"
          >
            {{ modulesFeedback.message }}
          </p>
        </section>
      </template>
    </div>
  </AdminShell>
</template>

<style scoped>
.p-admin-course-edit {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
}

.p-admin-course-edit__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-element);
}

.p-admin-course-edit__loading {
  padding: var(--space-card);
  border-radius: var(--radius-card);
  background-color: var(--surface-subtle);
  color: var(--text-secondary);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
}

.p-admin-course-edit__section {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
}

.p-admin-course-edit__form {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
  max-width: 780px;
}

.p-admin-course-edit__actions-card,
.p-admin-course-edit__card {
  display: flex;
  flex-direction: column;
  gap: var(--space-control);
  padding: var(--space-card);
  border: var(--border-width-subtle) solid var(--border-subtle);
  border-radius: var(--radius-card);
  background-color: var(--surface-subtle);
}

.p-admin-course-edit__actions-bar {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-element);
}

.p-admin-course-edit__actions-summary {
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  color: var(--text-secondary);
  white-space: nowrap;
}

.p-admin-course-edit__actions-buttons,
.p-admin-course-edit__confirm-delete,
.p-admin-course-edit__row-actions {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: var(--space-compact);
  flex-shrink: 0;
}

.p-admin-course-edit__confirm-delete {
  justify-content: flex-end;
}

.p-admin-course-edit__danger-btn {
  --btn-fg: var(--status-danger);
}

.p-admin-course-edit__danger-confirm-btn {
  --btn-bg: var(--status-danger);
  --btn-fg: var(--text-on-accent);
}

.p-admin-course-edit__footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-control);
}

.p-admin-course-edit__categories-layout {
  max-width: 760px;
}

.p-admin-course-edit__category-pills {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-compact);
}

.p-admin-course-edit__inline-form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--space-element);
}

.p-admin-course-edit__inline-input {
  flex: 1;
  min-width: 220px;
}

.p-admin-course-edit__modules-list-view {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
  max-width: 760px;
}

.p-admin-course-edit__list {
  display: flex;
  flex-direction: column;
  gap: var(--space-element);
}

.p-admin-course-edit__list-item,
.p-admin-course-edit__module-card,
.p-admin-course-edit__lesson-row {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-element);
  padding: var(--space-control);
  border: var(--border-width-subtle) solid var(--border-subtle);
  border-radius: var(--radius-card);
  background-color: var(--surface-canvas);
}

.p-admin-course-edit__module-main,
.p-admin-course-edit__lesson-main {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: var(--space-element);
  min-width: 0;
  flex: 1;
}

.p-admin-course-edit__lesson-meta {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: var(--space-compact);
  flex-shrink: 0;
  white-space: nowrap;
}

.p-admin-course-edit__reorder-controls {
  display: inline-flex;
  align-items: center;
  gap: var(--space-tight);
}

.p-admin-course-edit__grip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--text-secondary);
  cursor: grab;
}

.p-admin-course-edit__module-info {
  display: flex;
  flex-direction: column;
  gap: var(--space-tight);
}

.p-admin-course-edit__item-title {
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  font-weight: 500;
  color: var(--text-primary);
}

.p-admin-course-edit__item-meta {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  color: var(--text-secondary);
}

.p-admin-course-edit__icon-btn {
  --btn-px: var(--space-compact);
  --btn-py: var(--space-compact);
}

.p-admin-course-edit__module-split {
  display: grid;
  grid-template-columns: minmax(260px, 0.85fr) minmax(0, 1.45fr);
  align-items: start;
  gap: var(--space-feature);
}

.p-admin-course-edit__module-info-col,
.p-admin-course-edit__lessons-col {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
}

.p-admin-course-edit__lessons-header {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-control);
}

.p-admin-course-edit__status-pill {
  display: inline-flex;
  align-items: center;
  padding: var(--space-tight) var(--space-compact);
  border-radius: var(--radius-chip);
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  white-space: nowrap;
  flex-shrink: 0;
}

.p-admin-course-edit__status-pill.is-published {
  background-color: var(--accent-soft);
  color: var(--text-accent);
}

.p-admin-course-edit__status-pill.is-draft {
  background-color: var(--surface-muted);
  color: var(--text-secondary);
}

.p-admin-course-edit__empty-text {
  color: var(--text-secondary);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
}

.p-admin-course-edit__feedback {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-control);
  padding: var(--space-element) var(--space-control);
  border-radius: var(--radius-chip);
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
}

.p-admin-course-edit__feedback--success {
  background-color: var(--accent-soft);
  color: var(--text-accent);
}

.p-admin-course-edit__feedback--error {
  background-color: var(--status-hard-bg);
  color: var(--status-danger);
}

@media (max-width: 960px) {
  .p-admin-course-edit__module-split {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 720px) {
  .p-admin-course-edit__actions-bar,
  .p-admin-course-edit__actions-buttons,
  .p-admin-course-edit__list-item,
  .p-admin-course-edit__module-card,
  .p-admin-course-edit__lesson-row,
  .p-admin-course-edit__lesson-meta {
    flex-wrap: wrap;
  }
}
</style>
