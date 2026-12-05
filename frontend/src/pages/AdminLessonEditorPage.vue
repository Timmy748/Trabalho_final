<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  GripVertical,
  Plus,
  Trash,
  Upload,
  Video,
} from 'kubai-icons-vue/line';
import BaseButton from '@/components/atoms/BaseButton.vue';
import BaseInput from '@/components/atoms/BaseInput.vue';
import BaseTextarea from '@/components/atoms/BaseTextarea.vue';
import DifficultyBadge from '@/components/atoms/DifficultyBadge.vue';
import HeadingText from '@/components/atoms/HeadingText.vue';
import AdminShell from '@/components/molecules/AdminShell.vue';
import AvatarDropzone from '@/components/molecules/AvatarDropzone.vue';
import {
  resolveAssetUrl,
  useDeleteLesson,
  useDeleteLessonVideo,
  useGetLessonBySlug,
  useGetLessonVideoStatus,
  usePatchLesson,
  usePostLessonVideo,
  usePostModuleLesson,
  usePostUploadImage,
} from '@/composables/api';
import {
  isApiClientError,
  type ContentBlockDto,
  type LessonWithCourseDto,
  type VideoStatus,
} from '@/types/api';
import { formatSecondsToClock } from '@/utils/formatters';

type LessonDifficulty = 'beginner' | 'intermediate' | 'advanced';

interface EditableContentBlock {
  uid: number;
  title: string;
  body: string;
  cite: string;
  image: string;
  imagePreviewDataUrl: string | null;
  uploadingImage: boolean;
  imageError: string | null;
}

interface FeedbackMessage {
  tone: 'success' | 'error';
  message: string;
}

const DIFFICULTY_OPTIONS: readonly { value: LessonDifficulty; label: string }[] = [
  { value: 'beginner', label: 'beginner' },
  { value: 'intermediate', label: 'intermediate' },
  { value: 'advanced', label: 'advanced' },
];

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VIDEO_POLL_INTERVAL_MS = 2500;
const ACCEPTED_VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.mkv', '.webm']);
const ACCEPTED_VIDEO_MIME_TYPES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/x-matroska',
  'video/webm',
]);

const route = useRoute();
const router = useRouter();

const getLessonBySlugOp = useGetLessonBySlug();
const getLessonVideoStatusOp = useGetLessonVideoStatus();
const postModuleLessonOp = usePostModuleLesson();
const patchLessonOp = usePatchLesson();
const deleteLessonOp = useDeleteLesson();
const postLessonVideoOp = usePostLessonVideo();
const deleteLessonVideoOp = useDeleteLessonVideo();
const uploadImageOp = usePostUploadImage();

let nextBlockUid = 1;
let videoPollTimer: ReturnType<typeof setInterval> | null = null;
let loadSequence = 0;

const videoInputRef = ref<HTMLInputElement | null>(null);

const loadedLesson = ref<LessonWithCourseDto | null>(null);
const isLoadingLesson = ref(false);
const loadError = ref<string | null>(null);

const title = ref('');
const slug = ref('');
const slugTouched = ref(false);
const description = ref('');
const difficulty = ref<string>('beginner');
const readingDuration = ref<string | number>('0');
const isFree = ref(false);
const published = ref(false);
const contentBlocks = ref<EditableContentBlock[]>([]);

const queuedVideoFile = ref<File | null>(null);
const videoStatus = ref<VideoStatus>(null);
const videoDuration = ref<number | null>(null);
const videoError = ref<string | null>(null);
const isVideoDragActive = ref(false);
const isUploadingVideo = ref(false);
const isDeletingVideo = ref(false);

const titleError = ref<string | null>(null);
const slugError = ref<string | null>(null);
const readingDurationError = ref<string | null>(null);
const formFeedback = ref<FeedbackMessage | null>(null);
const confirmingDeleteLesson = ref(false);
const draggedBlockUid = ref<number | null>(null);

function readRouteParam(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (Array.isArray(value)) {
    const first: unknown = value[0];
    if (typeof first === 'string') {
      const trimmed = first.trim();
      return trimmed.length > 0 ? trimmed : null;
    }
  }
  return null;
}

const routeLessonParam = computed(() => readRouteParam(route.params.lessonId));
const routeModuleIdParam = computed(() => readRouteParam(route.params.moduleId));

const parsedModuleId = computed<number | null>(() => {
  if (!routeModuleIdParam.value) {
    return null;
  }
  const num = Number(routeModuleIdParam.value);
  return Number.isInteger(num) && num > 0 ? num : null;
});

const isEditMode = computed(() => routeLessonParam.value !== null);

const pageHeading = computed(() => (isEditMode.value ? 'Editar aula' : 'Adicionar aula'));

const isSubmitting = computed(
  () => postModuleLessonOp.isLoading.value || patchLessonOp.isLoading.value || isUploadingVideo.value,
);

const isAnyBlockUploading = computed(() =>
  contentBlocks.value.some((block) => block.uploadingImage),
);

const videoStatusLabel = computed(() => {
  switch (videoStatus.value) {
    case 'pending':
      return 'na fila';
    case 'processing':
      return 'processando HLS';
    case 'ready':
      return 'pronto para reprodução';
    case 'failed':
      return 'falhou';
    default:
      return 'sem vídeo';
  }
});

const videoStatusToneClass = computed(() => {
  switch (videoStatus.value) {
    case 'ready':
      return 'is-ready';
    case 'pending':
    case 'processing':
      return 'is-processing';
    case 'failed':
      return 'is-failed';
    default:
      return 'is-empty';
  }
});

const formattedVideoDuration = computed(() => {
  if (videoStatus.value !== 'ready' || videoDuration.value === null) {
    return null;
  }
  return formatSecondsToClock(videoDuration.value);
});

const videoStatusText = computed(() =>
  formattedVideoDuration.value
    ? `${videoStatusLabel.value} · ${formattedVideoDuration.value}`
    : videoStatusLabel.value,
);

const canDeleteVideo = computed(
  () =>
    isEditMode.value &&
    loadedLesson.value !== null &&
    videoStatus.value !== null &&
    !isUploadingVideo.value &&
    !isDeletingVideo.value,
);

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function createEmptyBlock(initial?: Partial<ContentBlockDto>): EditableContentBlock {
  const uid = nextBlockUid;
  nextBlockUid += 1;
  return {
    uid,
    title: initial?.title ?? '',
    body: initial?.body ?? '',
    cite: initial?.cite ?? '',
    image: initial?.image ?? '',
    imagePreviewDataUrl: null,
    uploadingImage: false,
    imageError: null,
  };
}

function stopVideoPolling(): void {
  if (videoPollTimer !== null) {
    clearInterval(videoPollTimer);
    videoPollTimer = null;
  }
}

async function pollVideoStatusOnce(lessonSlug: string): Promise<void> {
  try {
    const status = await getLessonVideoStatusOp.execute(lessonSlug);
    videoStatus.value = status.videoStatus;
    videoDuration.value = status.videoDuration;
    if (status.videoStatus !== 'pending' && status.videoStatus !== 'processing') {
      stopVideoPolling();
    }
  } catch (error: unknown) {
    videoError.value = isApiClientError(error)
      ? error.message
      : 'Não foi possível verificar o status do vídeo.';
    stopVideoPolling();
  }
}

function ensureVideoPolling(lessonSlug: string): void {
  if (videoStatus.value !== 'pending' && videoStatus.value !== 'processing') {
    stopVideoPolling();
    return;
  }
  if (videoPollTimer !== null) {
    return;
  }
  videoPollTimer = setInterval(() => {
    void pollVideoStatusOnce(lessonSlug);
  }, VIDEO_POLL_INTERVAL_MS);
}

function resetFormForCreate(): void {
  stopVideoPolling();
  loadedLesson.value = null;
  loadError.value = null;
  title.value = '';
  slug.value = '';
  slugTouched.value = false;
  description.value = '';
  difficulty.value = 'beginner';
  readingDuration.value = '0';
  isFree.value = false;
  published.value = false;
  contentBlocks.value = [];
  queuedVideoFile.value = null;
  videoStatus.value = null;
  videoDuration.value = null;
  videoError.value = null;
  titleError.value = null;
  slugError.value = null;
  readingDurationError.value = null;
  formFeedback.value = null;
  confirmingDeleteLesson.value = false;
}

function hydrateFromLesson(lesson: LessonWithCourseDto): void {
  loadedLesson.value = lesson;
  title.value = lesson.title;
  slug.value = lesson.slug;
  slugTouched.value = true;
  description.value = lesson.description;
  difficulty.value = lesson.difficulty || 'beginner';
  readingDuration.value = String(lesson.readingDuration);
  isFree.value = lesson.isFree;
  published.value = lesson.published;
  contentBlocks.value = lesson.contentBlocks.map((block) => createEmptyBlock(block));
  queuedVideoFile.value = null;
  videoStatus.value = lesson.videoStatus;
  videoDuration.value = lesson.videoDuration;
  videoError.value = null;
  titleError.value = null;
  slugError.value = null;
  readingDurationError.value = null;
  formFeedback.value = null;
  confirmingDeleteLesson.value = false;

  if (lesson.videoStatus === 'pending' || lesson.videoStatus === 'processing') {
    ensureVideoPolling(lesson.slug);
  } else {
    stopVideoPolling();
  }
}

async function loadLessonForEdit(lessonParam: string): Promise<void> {
  const currentLoad = ++loadSequence;
  stopVideoPolling();
  isLoadingLesson.value = true;
  loadError.value = null;
  loadedLesson.value = null;

  try {
    const fetched = await getLessonBySlugOp.execute(lessonParam);
    if (currentLoad !== loadSequence) {
      return;
    }
    hydrateFromLesson(fetched);
  } catch (error: unknown) {
    if (currentLoad !== loadSequence) {
      return;
    }
    loadError.value = isApiClientError(error)
      ? error.message
      : 'Não foi possível carregar os dados da aula.';
  } finally {
    if (currentLoad === loadSequence) {
      isLoadingLesson.value = false;
    }
  }
}

watch(
  () => [routeLessonParam.value, routeModuleIdParam.value] as const,
  ([lessonParam]) => {
    if (lessonParam !== null) {
      void loadLessonForEdit(lessonParam);
    } else {
      loadSequence += 1;
      isLoadingLesson.value = false;
      resetFormForCreate();
    }
  },
  { immediate: true },
);

watch(title, (nextTitle) => {
  if (titleError.value) {
    titleError.value = null;
  }
  if (!isEditMode.value && !slugTouched.value) {
    slug.value = slugify(nextTitle);
  }
});

watch(slug, () => {
  if (slugError.value) {
    slugError.value = null;
  }
});

watch(readingDuration, () => {
  if (readingDurationError.value) {
    readingDurationError.value = null;
  }
});

onBeforeUnmount(() => {
  stopVideoPolling();
});

function handleSlugInput(value: string): void {
  slugTouched.value = true;
  slug.value = value;
}

function regenerateSlugFromTitle(): void {
  slug.value = slugify(title.value);
  slugTouched.value = true;
}

function selectDifficulty(value: LessonDifficulty): void {
  difficulty.value = value;
}

function toggleIsFree(): void {
  isFree.value = !isFree.value;
}

function togglePublished(): void {
  published.value = !published.value;
}

function addContentBlock(): void {
  contentBlocks.value = [...contentBlocks.value, createEmptyBlock()];
}

function removeContentBlock(uid: number): void {
  contentBlocks.value = contentBlocks.value.filter((block) => block.uid !== uid);
}

function moveContentBlock(index: number, direction: -1 | 1): void {
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= contentBlocks.value.length) {
    return;
  }
  const copy = [...contentBlocks.value];
  const current = copy[index];
  const target = copy[targetIndex];
  if (!current || !target) {
    return;
  }
  copy[index] = target;
  copy[targetIndex] = current;
  contentBlocks.value = copy;
}

function handleBlockDragStart(uid: number): void {
  draggedBlockUid.value = uid;
}

function handleBlockDrop(targetUid: number): void {
  if (draggedBlockUid.value === null || draggedBlockUid.value === targetUid) {
    draggedBlockUid.value = null;
    return;
  }
  const sourceIndex = contentBlocks.value.findIndex((b) => b.uid === draggedBlockUid.value);
  const targetIndex = contentBlocks.value.findIndex((b) => b.uid === targetUid);
  draggedBlockUid.value = null;
  if (sourceIndex === -1 || targetIndex === -1) {
    return;
  }
  const copy = [...contentBlocks.value];
  const [moved] = copy.splice(sourceIndex, 1);
  if (!moved) {
    return;
  }
  copy.splice(targetIndex, 0, moved);
  contentBlocks.value = copy;
}

function handleBlockDragEnd(): void {
  draggedBlockUid.value = null;
}

function updateBlockField(uid: number, field: 'title' | 'body' | 'cite' | 'image', value: string): void {
  const block = contentBlocks.value.find((item) => item.uid === uid);
  if (!block) {
    return;
  }
  block[field] = value;
  if (field === 'image') {
    block.imagePreviewDataUrl = null;
    block.imageError = null;
  }
}

function resolveBlockImagePreview(block: EditableContentBlock): string | null {
  return block.imagePreviewDataUrl ?? resolveAssetUrl(block.image);
}

function clearBlockImage(uid: number): void {
  const block = contentBlocks.value.find((item) => item.uid === uid);
  if (!block) {
    return;
  }
  block.image = '';
  block.imagePreviewDataUrl = null;
  block.imageError = null;
}

async function handleBlockImageSelected(uid: number, file: File): Promise<void> {
  const block = contentBlocks.value.find((item) => item.uid === uid);
  if (!block) {
    return;
  }
  block.uploadingImage = true;
  block.imageError = null;
  try {
    const uploaded = await uploadImageOp.execute(file);
    block.image = uploaded.url;
  } catch (error: unknown) {
    block.imagePreviewDataUrl = null;
    block.imageError = isApiClientError(error)
      ? error.message
      : 'Não foi possível enviar a imagem do bloco.';
  } finally {
    block.uploadingImage = false;
  }
}

function handleBlockImageDataUrl(uid: number, dataUrl: string): void {
  const block = contentBlocks.value.find((item) => item.uid === uid);
  if (!block) {
    return;
  }
  block.imagePreviewDataUrl = dataUrl;
  block.imageError = null;
}

function isValidVideoFile(file: File): boolean {
  if (ACCEPTED_VIDEO_MIME_TYPES.has(file.type)) {
    return true;
  }
  const lowerName = file.name.toLowerCase();
  for (const ext of ACCEPTED_VIDEO_EXTENSIONS) {
    if (lowerName.endsWith(ext)) {
      return true;
    }
  }
  return false;
}

async function uploadLessonVideoFile(lessonId: number, lessonSlug: string, file: File): Promise<void> {
  isUploadingVideo.value = true;
  videoError.value = null;
  try {
    const result = await postLessonVideoOp.execute(lessonId, file);
    videoStatus.value = result.videoStatus;
    videoDuration.value = null;
    ensureVideoPolling(lessonSlug);
  } catch (error: unknown) {
    videoError.value = isApiClientError(error)
      ? error.message
      : 'Não foi possível enviar o vídeo da aula.';
    throw error;
  } finally {
    isUploadingVideo.value = false;
  }
}

async function handleVideoFile(file: File): Promise<void> {
  videoError.value = null;
  if (!isValidVideoFile(file)) {
    videoError.value = 'Formato de vídeo inválido. Use .mp4, .mov, .mkv ou .webm.';
    return;
  }

  if (!isEditMode.value || loadedLesson.value === null) {
    queuedVideoFile.value = file;
    return;
  }

  try {
    await uploadLessonVideoFile(loadedLesson.value.id, loadedLesson.value.slug, file);
  } catch {
    return;
  }
}

function openVideoPicker(): void {
  if (isUploadingVideo.value || isDeletingVideo.value) {
    return;
  }
  videoInputRef.value?.click();
}

function handleVideoInputChange(event: Event): void {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) {
    return;
  }
  const file = input.files?.[0];
  if (file) {
    void handleVideoFile(file);
  }
  input.value = '';
}

function handleVideoDragOver(event: DragEvent): void {
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'copy';
  }
  isVideoDragActive.value = true;
}

function handleVideoDragLeave(): void {
  isVideoDragActive.value = false;
}

function handleVideoDrop(event: DragEvent): void {
  isVideoDragActive.value = false;
  const file = event.dataTransfer?.files[0];
  if (file) {
    void handleVideoFile(file);
  }
}

function clearQueuedVideo(): void {
  queuedVideoFile.value = null;
  videoError.value = null;
}

async function handleDeleteVideo(): Promise<void> {
  if (!loadedLesson.value || isDeletingVideo.value || isUploadingVideo.value) {
    return;
  }
  videoError.value = null;
  isDeletingVideo.value = true;
  try {
    await deleteLessonVideoOp.execute(loadedLesson.value.id);
    stopVideoPolling();
    videoStatus.value = null;
    videoDuration.value = null;
  } catch (error: unknown) {
    videoError.value = isApiClientError(error)
      ? error.message
      : 'Não foi possível deletar o vídeo.';
  } finally {
    isDeletingVideo.value = false;
  }
}

function normalizeContentBlocks(blocks: readonly EditableContentBlock[]): ContentBlockDto[] {
  return blocks.map((block) => {
    const trimmedCite = block.cite.trim();
    const trimmedImage = block.image.trim();
    return {
      title: block.title.trim(),
      body: block.body.trim(),
      ...(trimmedCite.length > 0 ? { cite: trimmedCite } : {}),
      ...(trimmedImage.length > 0 ? { image: trimmedImage } : {}),
    };
  });
}

function validateForm(): number | null {
  titleError.value = null;
  slugError.value = null;
  readingDurationError.value = null;

  let valid = true;
  if (title.value.trim().length === 0) {
    titleError.value = 'Informe o nome da aula.';
    valid = false;
  }

  const trimmedSlug = slug.value.trim();
  if (!SLUG_PATTERN.test(trimmedSlug)) {
    slugError.value = 'Informe um slug válido (apenas letras minúsculas, números e hífens).';
    valid = false;
  }

  const readingRaw = String(readingDuration.value).trim();
  const parsedReading = Number(readingRaw);
  if (readingRaw.length === 0 || !Number.isInteger(parsedReading) || parsedReading < 0) {
    readingDurationError.value = 'Informe um tempo de leitura inteiro igual ou maior que zero.';
    valid = false;
  }

  return valid ? parsedReading : null;
}

async function handleSubmit(): Promise<void> {
  if (isSubmitting.value || isAnyBlockUploading.value) {
    return;
  }

  formFeedback.value = null;
  const parsedReading = validateForm();
  if (parsedReading === null) {
    return;
  }

  const normalizedBlocks = normalizeContentBlocks(contentBlocks.value);
  const trimmedTitle = title.value.trim();
  const trimmedSlug = slug.value.trim();
  const trimmedDifficulty = difficulty.value.trim() || 'beginner';

  if (isEditMode.value) {
    if (!loadedLesson.value) {
      return;
    }
    try {
      const updated = await patchLessonOp.execute(loadedLesson.value.id, {
        title: trimmedTitle,
        slug: trimmedSlug,
        description: description.value,
        difficulty: trimmedDifficulty,
        content_blocks: normalizedBlocks,
        reading_duration: parsedReading,
        is_free: isFree.value,
        published: published.value,
      });
      loadedLesson.value = {
        ...loadedLesson.value,
        ...updated,
      };
      formFeedback.value = {
        tone: 'success',
        message: 'Aula atualizada com sucesso.',
      };
      if (updated.slug !== routeLessonParam.value) {
        await router.replace(`/admin/aulas/${encodeURIComponent(updated.slug)}`);
      }
    } catch (error: unknown) {
      formFeedback.value = {
        tone: 'error',
        message: isApiClientError(error)
          ? error.message
          : 'Não foi possível atualizar a aula.',
      };
    }
    return;
  }

  if (parsedModuleId.value === null) {
    formFeedback.value = {
      tone: 'error',
      message: 'Módulo inválido para criação de aula.',
    };
    return;
  }

  try {
    const created = await postModuleLessonOp.execute(parsedModuleId.value, {
      title: trimmedTitle,
      slug: trimmedSlug,
      description: description.value,
      difficulty: trimmedDifficulty,
      content_blocks: normalizedBlocks,
      reading_duration: parsedReading,
      is_free: isFree.value,
      published: published.value,
    });

    if (queuedVideoFile.value !== null) {
      try {
        await uploadLessonVideoFile(created.id, created.slug, queuedVideoFile.value);
      } catch {
        formFeedback.value = {
          tone: 'error',
          message: 'Aula criada, mas não foi possível enviar o vídeo.',
        };
      }
      queuedVideoFile.value = null;
    }

    await router.push(`/admin/aulas/${encodeURIComponent(created.slug)}`);
  } catch (error: unknown) {
    formFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível criar a aula.',
    };
  }
}

async function handleDeleteLesson(): Promise<void> {
  if (!loadedLesson.value || deleteLessonOp.isLoading.value) {
    return;
  }
  formFeedback.value = null;
  try {
    await deleteLessonOp.execute(loadedLesson.value.id);
    stopVideoPolling();
    await router.push('/admin/cursos');
  } catch (error: unknown) {
    confirmingDeleteLesson.value = false;
    formFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível deletar a aula.',
    };
  }
}

function handleGoBack(): void {
  const historyState = router.options.history.state as { back?: unknown } | undefined;
  if (historyState?.back) {
    router.back();
    return;
  }
  void router.push('/admin/cursos');
}
</script>

<template>
  <AdminShell active-tab="courses">
    <div class="p-admin-lesson-editor">
      <header class="p-admin-lesson-editor__header">
        <HeadingText as="h1" size="heading" weight="bold">
          {{ pageHeading }}
        </HeadingText>
      </header>

      <div v-if="isEditMode && isLoadingLesson" class="p-admin-lesson-editor__state-card">
        <p class="p-admin-lesson-editor__state-text">Carregando dados da aula...</p>
      </div>

      <div v-else-if="isEditMode && loadError" class="p-admin-lesson-editor__state-card">
        <p class="p-admin-lesson-editor__feedback p-admin-lesson-editor__feedback--error" role="alert">
          {{ loadError }}
        </p>
        <div class="p-admin-lesson-editor__footer-left">
          <BaseButton variant="tertiary" label="voltar" icon-position="left" @click="handleGoBack">
            <template #icon>
              <ChevronLeft :size="16" color="currentColor" variant="fill" trigger="parent" />
            </template>
          </BaseButton>
        </div>
      </div>

      <form v-else class="p-admin-lesson-editor__form" @submit.prevent="handleSubmit">
        <section class="p-admin-lesson-editor__section p-admin-lesson-editor__video-panel">
          <div class="p-admin-lesson-editor__section-head">
            <div class="p-admin-lesson-editor__section-title" data-kubai-trigger>
              <Video :size="20" color="var(--accent-primary)" variant="fill" trigger="parent" />
              <HeadingText as="h2" size="lead" weight="medium">
                Vídeo da aula
              </HeadingText>
            </div>

            <div class="p-admin-lesson-editor__video-badges">
              <span
                class="p-admin-lesson-editor__video-status"
                :class="videoStatusToneClass"
                data-testid="video-status-badge"
              >
                {{ videoStatusText }}
              </span>
              <BaseButton
                v-if="canDeleteVideo"
                variant="surface"
                label="deletar vídeo"
                icon-position="left"
                :loading="isDeletingVideo"
                data-testid="delete-video-button"
                @click="handleDeleteVideo"
              >
                <template #icon>
                  <Trash :size="16" color="var(--status-danger)" variant="fill" trigger="parent" />
                </template>
              </BaseButton>
            </div>
          </div>

          <div
            class="p-admin-lesson-editor__video-dropzone"
            :class="{ 'is-dragging': isVideoDragActive, 'is-loading': isUploadingVideo }"
            role="button"
            tabindex="0"
            aria-label="Selecionar arquivo de vídeo"
            data-kubai-trigger
            data-testid="video-dropzone"
            @click="openVideoPicker"
            @keydown.enter.prevent="openVideoPicker"
            @keydown.space.prevent="openVideoPicker"
            @dragenter.prevent="isVideoDragActive = true"
            @dragover.prevent="handleVideoDragOver"
            @dragleave.prevent="handleVideoDragLeave"
            @drop.prevent="handleVideoDrop"
          >
            <input
              ref="videoInputRef"
              type="file"
              class="p-admin-lesson-editor__hidden-input"
              accept=".mp4,.mov,.mkv,.webm,video/mp4,video/quicktime,video/x-matroska,video/webm"
              tabindex="-1"
              aria-hidden="true"
              data-testid="video-file-input"
              @click.stop
              @change="handleVideoInputChange"
            />

            <div class="p-admin-lesson-editor__video-halo">
              <Upload :size="28" color="var(--accent-primary)" variant="fill" trigger="parent" />
            </div>

            <p v-if="isUploadingVideo" class="p-admin-lesson-editor__video-caption">
              Enviando vídeo...
            </p>
            <p v-else-if="queuedVideoFile" class="p-admin-lesson-editor__video-caption">
              Vídeo selecionado para envio automático após criar a aula: {{ queuedVideoFile.name }}
            </p>
            <p v-else class="p-admin-lesson-editor__video-caption">
              Arraste ou selecione um vídeo (.mp4, .mov, .mkv, .webm)
            </p>

            <p v-if="!isEditMode" class="p-admin-lesson-editor__video-hint">
              Ao criar a aula, o vídeo selecionado na fila será enviado automaticamente para processamento HLS.
            </p>
          </div>

          <div v-if="queuedVideoFile && !isEditMode" class="p-admin-lesson-editor__queued-file">
            <span class="p-admin-lesson-editor__queued-name">{{ queuedVideoFile.name }}</span>
            <BaseButton
              variant="ghost"
              label="remover arquivo"
              @click="clearQueuedVideo"
            />
          </div>

          <p
            v-if="videoError"
            class="p-admin-lesson-editor__feedback p-admin-lesson-editor__feedback--error"
            role="alert"
          >
            {{ videoError }}
          </p>
        </section>

        <section class="p-admin-lesson-editor__section">
          <BaseInput
            id="lesson-title"
            v-model="title"
            label="nome"
            placeholder="Introdução ao Vue 3"
            :error="titleError"
            :disabled="isSubmitting"
          />

          <div class="p-admin-lesson-editor__slug-row">
            <div class="p-admin-lesson-editor__slug-input">
              <BaseInput
                id="lesson-slug"
                :model-value="slug"
                label="slug"
                placeholder="introducao-ao-vue-3"
                :error="slugError"
                :disabled="isSubmitting"
                @update:model-value="handleSlugInput"
              />
            </div>
            <BaseButton
              variant="surface"
              label="gerar slug"
              :disabled="isSubmitting || title.trim().length === 0"
              @click="regenerateSlugFromTitle"
            />
          </div>

          <BaseTextarea
            id="lesson-description"
            v-model="description"
            label="descricao"
            placeholder="Descreva o conteúdo desta aula..."
            :rows="5"
            :disabled="isSubmitting"
          />

          <div class="p-admin-lesson-editor__field-group">
            <div class="p-admin-lesson-editor__difficulty-head">
              <span class="p-admin-lesson-editor__label">dificuldade</span>
              <DifficultyBadge :difficulty="difficulty" />
            </div>

            <div class="p-admin-lesson-editor__difficulty-pills" role="group" aria-label="dificuldade">
              <button
                v-for="option in DIFFICULTY_OPTIONS"
                :key="option.value"
                type="button"
                class="p-admin-lesson-editor__pill"
                :class="{ 'is-active': difficulty === option.value }"
                :aria-pressed="difficulty === option.value"
                :data-difficulty="option.value"
                @click="selectDifficulty(option.value)"
              >
                {{ option.label }}
              </button>
            </div>
          </div>

          <div class="p-admin-lesson-editor__meta-row">
            <div class="p-admin-lesson-editor__number-field">
              <label for="lesson-reading-duration" class="p-admin-lesson-editor__label">
                tempo de leitura (minutos)
              </label>
              <div
                class="p-admin-lesson-editor__number-box"
                :class="{ 'has-error': Boolean(readingDurationError) }"
              >
                <input
                  id="lesson-reading-duration"
                  v-model="readingDuration"
                  type="number"
                  min="0"
                  step="1"
                  class="p-admin-lesson-editor__number-control"
                  :disabled="isSubmitting"
                />
              </div>
              <p
                v-if="readingDurationError"
                class="p-admin-lesson-editor__field-error"
                role="alert"
              >
                {{ readingDurationError }}
              </p>
            </div>

            <div class="p-admin-lesson-editor__toggles">
              <button
                type="button"
                role="switch"
                :aria-checked="isFree"
                class="p-admin-lesson-editor__toggle"
                :class="{ 'is-active': isFree }"
                data-testid="toggle-is-free"
                @click="toggleIsFree"
              >
                <span class="p-admin-lesson-editor__toggle-track" aria-hidden="true">
                  <span class="p-admin-lesson-editor__toggle-thumb" />
                </span>
                <span class="p-admin-lesson-editor__toggle-label">aula gratuita</span>
              </button>

              <button
                type="button"
                role="switch"
                :aria-checked="published"
                class="p-admin-lesson-editor__toggle"
                :class="{ 'is-active': published }"
                data-testid="toggle-published"
                @click="togglePublished"
              >
                <span class="p-admin-lesson-editor__toggle-track" aria-hidden="true">
                  <span class="p-admin-lesson-editor__toggle-thumb" />
                </span>
                <span class="p-admin-lesson-editor__toggle-label">publicada</span>
              </button>
            </div>
          </div>
        </section>

        <section class="p-admin-lesson-editor__section">
          <div class="p-admin-lesson-editor__section-head">
            <HeadingText as="h2" size="lead" weight="bold">
              Conteúdo em blocos
            </HeadingText>

            <BaseButton
              variant="secondary"
              label="adicionar bloco"
              icon-position="left"
              data-testid="add-block-button"
              @click="addContentBlock"
            >
              <template #icon>
                <Plus :size="16" color="currentColor" variant="fill" trigger="parent" />
              </template>
            </BaseButton>
          </div>

          <p v-if="contentBlocks.length === 0" class="p-admin-lesson-editor__empty-blocks">
            Nenhum bloco adicionado ainda. Clique em "adicionar bloco" para estruturar o conteúdo escrito da aula.
          </p>

          <div v-else class="p-admin-lesson-editor__blocks-list">
            <article
              v-for="(block, index) in contentBlocks"
              :key="block.uid"
              class="p-admin-lesson-editor__block-card"
              :data-testid="`content-block-${index}`"
              draggable="true"
              @dragstart="handleBlockDragStart(block.uid)"
              @dragover.prevent
              @drop.prevent="handleBlockDrop(block.uid)"
              @dragend="handleBlockDragEnd"
            >
              <div class="p-admin-lesson-editor__block-header">
                <div class="p-admin-lesson-editor__block-title" data-kubai-trigger>
                  <GripVertical :size="16" color="var(--text-secondary)" variant="fill" trigger="parent" />
                  <span>Bloco {{ index + 1 }}</span>
                </div>

                <div class="p-admin-lesson-editor__block-actions">
                  <BaseButton
                    variant="surface"
                    :disabled="index === 0"
                    aria-label="Mover bloco para cima"
                    :data-testid="`move-block-up-${index}`"
                    @click="moveContentBlock(index, -1)"
                  >
                    <template #icon>
                      <ChevronUp :size="16" color="currentColor" variant="fill" trigger="parent" />
                    </template>
                  </BaseButton>

                  <BaseButton
                    variant="surface"
                    :disabled="index === contentBlocks.length - 1"
                    aria-label="Mover bloco para baixo"
                    :data-testid="`move-block-down-${index}`"
                    @click="moveContentBlock(index, 1)"
                  >
                    <template #icon>
                      <ChevronDown :size="16" color="currentColor" variant="fill" trigger="parent" />
                    </template>
                  </BaseButton>

                  <BaseButton
                    variant="surface"
                    aria-label="Remover bloco"
                    :data-testid="`remove-block-${index}`"
                    @click="removeContentBlock(block.uid)"
                  >
                    <template #icon>
                      <Trash :size="16" color="var(--status-danger)" variant="fill" trigger="parent" />
                    </template>
                  </BaseButton>
                </div>
              </div>

              <div class="p-admin-lesson-editor__block-fields">
                <BaseInput
                  :id="`block-title-${block.uid}`"
                  :model-value="block.title"
                  label="título"
                  placeholder="Título da seção"
                  @update:model-value="(val) => updateBlockField(block.uid, 'title', val)"
                />

                <BaseTextarea
                  :id="`block-body-${block.uid}`"
                  :model-value="block.body"
                  label="conteúdo"
                  placeholder="Escreva o conteúdo deste bloco..."
                  :rows="4"
                  @update:model-value="(val) => updateBlockField(block.uid, 'body', val)"
                />

                <BaseInput
                  :id="`block-cite-${block.uid}`"
                  :model-value="block.cite"
                  label="citação (cite)"
                  placeholder="Citação opcional"
                  @update:model-value="(val) => updateBlockField(block.uid, 'cite', val)"
                />

                <div class="p-admin-lesson-editor__block-image">
                  <AvatarDropzone
                    :preview-url="resolveBlockImagePreview(block)"
                    :loading="block.uploadingImage"
                    :error-message="block.imageError"
                    label="imagem"
                    prompt-text="Arraste ou selecione uma imagem opcional para o bloco"
                    @file-selected="(file) => handleBlockImageSelected(block.uid, file)"
                    @data-url-ready="(dataUrl) => handleBlockImageDataUrl(block.uid, dataUrl)"
                  />

                  <div class="p-admin-lesson-editor__block-image-url">
                    <BaseInput
                      :id="`block-image-${block.uid}`"
                      :model-value="block.image"
                      label="URL da imagem (opcional)"
                      placeholder="/assets/imagem.png"
                      @update:model-value="(val) => updateBlockField(block.uid, 'image', val)"
                    />
                    <BaseButton
                      v-if="block.image.trim().length > 0 || block.imagePreviewDataUrl !== null"
                      variant="ghost"
                      label="limpar imagem"
                      @click="clearBlockImage(block.uid)"
                    />
                  </div>
                </div>
              </div>
            </article>
          </div>
        </section>

        <p
          v-if="formFeedback"
          class="p-admin-lesson-editor__feedback"
          :class="`p-admin-lesson-editor__feedback--${formFeedback.tone}`"
          :role="formFeedback.tone === 'error' ? 'alert' : 'status'"
        >
          {{ formFeedback.message }}
        </p>

        <footer class="p-admin-lesson-editor__footer">
          <div class="p-admin-lesson-editor__footer-left">
            <BaseButton
              variant="tertiary"
              label="voltar"
              icon-position="left"
              data-testid="back-button"
              @click="handleGoBack"
            >
              <template #icon>
                <ChevronLeft :size="16" color="currentColor" variant="fill" trigger="parent" />
              </template>
            </BaseButton>
          </div>

          <div class="p-admin-lesson-editor__footer-right">
            <template v-if="isEditMode && loadedLesson">
              <template v-if="!confirmingDeleteLesson">
                <BaseButton
                  variant="surface"
                  label="deletar aula"
                  icon-position="left"
                  data-testid="delete-lesson-button"
                  @click="confirmingDeleteLesson = true"
                >
                  <template #icon>
                    <Trash :size="16" color="var(--status-danger)" variant="fill" trigger="parent" />
                  </template>
                </BaseButton>
              </template>
              <div v-else class="p-admin-lesson-editor__confirm-delete">
                <BaseButton
                  variant="surface"
                  label="cancelar"
                  :disabled="deleteLessonOp.isLoading.value"
                  @click="confirmingDeleteLesson = false"
                />
                <BaseButton
                  variant="invert"
                  label="confirmar exclusão"
                  :loading="deleteLessonOp.isLoading.value"
                  data-testid="confirm-delete-lesson-button"
                  @click="handleDeleteLesson"
                />
              </div>
            </template>

            <BaseButton
              type="submit"
              variant="primary"
              :label="isEditMode ? 'salvar' : 'criar'"
              :loading="isSubmitting"
              :disabled="isAnyBlockUploading"
              data-testid="submit-lesson-button"
            />
          </div>
        </footer>
      </form>
    </div>
  </AdminShell>
</template>

<style scoped>
.p-admin-lesson-editor {
  --lesson-editor-max-width: 720px;

  display: flex;
  flex-direction: column;
  gap: var(--space-card);
  width: 100%;
  max-width: var(--lesson-editor-max-width);
}

.p-admin-lesson-editor__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-control);
}

.p-admin-lesson-editor__form {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
}

.p-admin-lesson-editor__section {
  display: flex;
  flex-direction: column;
  gap: var(--space-control);
}

.p-admin-lesson-editor__section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-element);
}

.p-admin-lesson-editor__section-title {
  display: inline-flex;
  align-items: center;
  gap: var(--space-compact);
}

.p-admin-lesson-editor__video-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-element);
}

.p-admin-lesson-editor__video-status {
  display: inline-flex;
  align-items: center;
  padding: var(--space-tight) var(--space-element);
  border-radius: var(--radius-chip);
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  line-height: var(--p-line-height-tight);
  background-color: var(--surface-muted);
  color: var(--text-secondary);
}

.p-admin-lesson-editor__video-status.is-ready {
  background-color: var(--status-easy-bg);
  color: var(--status-easy-fg);
}

.p-admin-lesson-editor__video-status.is-processing {
  background-color: var(--status-medium-bg);
  color: var(--status-medium-fg);
}

.p-admin-lesson-editor__video-status.is-failed {
  background-color: var(--status-hard-bg);
  color: var(--status-hard-fg);
}

.p-admin-lesson-editor__video-dropzone {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-element);
  min-height: 180px;
  padding: var(--space-card);
  border: 1px solid var(--border-contrast);
  border-radius: var(--radius-card);
  background-color: var(--surface-muted);
  color: var(--text-primary);
  cursor: pointer;
  transition:
    background-color var(--duration-ui) var(--ease-out-quart),
    border-color var(--duration-ui) var(--ease-out-quart);
}

.p-admin-lesson-editor__video-dropzone:hover:not(.is-loading) {
  background-color: var(--surface-strong);
}

.p-admin-lesson-editor__video-dropzone.is-dragging {
  background-color: var(--accent-soft);
  border-color: var(--accent-primary);
  border-style: dashed;
  border-width: 2px;
}

.p-admin-lesson-editor__video-dropzone.is-loading {
  cursor: progress;
  opacity: 0.75;
}

.p-admin-lesson-editor__hidden-input {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.p-admin-lesson-editor__video-halo {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 64px;
  height: 64px;
  border-radius: var(--radius-control);
  background-color: var(--accent-soft);
}

.p-admin-lesson-editor__video-caption {
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  font-weight: 500;
  line-height: var(--p-line-height-snug);
  text-align: center;
  color: var(--text-primary);
}

.p-admin-lesson-editor__video-hint {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  line-height: var(--p-line-height-snug);
  text-align: center;
  color: var(--text-secondary);
}

.p-admin-lesson-editor__queued-file {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-element);
  padding: var(--space-element) var(--space-control);
  border-radius: var(--radius-chip);
  background-color: var(--accent-soft);
}

.p-admin-lesson-editor__queued-name {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  color: var(--text-accent);
}

.p-admin-lesson-editor__slug-row {
  display: flex;
  align-items: flex-end;
  gap: var(--space-element);
}

.p-admin-lesson-editor__slug-input {
  flex: 1;
  min-width: 0;
}

.p-admin-lesson-editor__field-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-compact);
}

.p-admin-lesson-editor__label {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  line-height: var(--p-line-height-snug);
  color: var(--text-secondary);
}

.p-admin-lesson-editor__difficulty-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-element);
}

.p-admin-lesson-editor__difficulty-pills {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-compact);
}

.p-admin-lesson-editor__pill {
  padding: var(--space-compact) var(--space-control);
  border: var(--border-width-subtle) solid var(--border-subtle);
  border-radius: var(--radius-control);
  background-color: var(--surface-muted);
  color: var(--text-primary);
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  cursor: pointer;
  transition:
    background-color var(--duration-micro) var(--ease-hover),
    color var(--duration-micro) var(--ease-hover);
}

.p-admin-lesson-editor__pill.is-active {
  background-color: var(--accent-primary);
  border-color: var(--accent-primary);
  color: var(--text-on-accent);
}

.p-admin-lesson-editor__meta-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  align-items: end;
  gap: var(--space-control);
}

.p-admin-lesson-editor__number-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-compact);
}

.p-admin-lesson-editor__number-box {
  display: flex;
  align-items: center;
  padding: var(--space-control);
  border: var(--border-width-track) solid transparent;
  border-radius: var(--radius-control);
  background-color: var(--surface-muted);
}

.p-admin-lesson-editor__number-box:focus-within {
  border-color: var(--accent-primary);
}

.p-admin-lesson-editor__number-box.has-error {
  border-color: var(--status-danger);
}

.p-admin-lesson-editor__number-control {
  width: 100%;
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--text-primary);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  line-height: var(--p-line-height-snug);
  outline: none;
}

.p-admin-lesson-editor__field-error {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  color: var(--status-danger);
}

.p-admin-lesson-editor__toggles {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-control);
  padding-bottom: var(--space-compact);
}

.p-admin-lesson-editor__toggle {
  display: inline-flex;
  align-items: center;
  gap: var(--space-compact);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-primary);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  font-weight: 500;
  cursor: pointer;
}

.p-admin-lesson-editor__toggle-track {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 40px;
  height: 22px;
  padding: 2px;
  border-radius: var(--radius-control);
  background-color: var(--surface-strong);
  transition: background-color var(--duration-micro) var(--ease-hover);
}

.p-admin-lesson-editor__toggle.is-active .p-admin-lesson-editor__toggle-track {
  background-color: var(--accent-primary);
}

.p-admin-lesson-editor__toggle-thumb {
  width: 18px;
  height: 18px;
  border-radius: var(--radius-control);
  background-color: var(--surface-canvas);
  transition: transform var(--duration-micro) var(--ease-out-expo);
}

.p-admin-lesson-editor__toggle.is-active .p-admin-lesson-editor__toggle-thumb {
  transform: translateX(18px);
}

.p-admin-lesson-editor__empty-blocks {
  padding: var(--space-card);
  border: var(--border-width-subtle) dashed var(--border-subtle);
  border-radius: var(--radius-card);
  background-color: var(--surface-subtle);
  color: var(--text-secondary);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  line-height: var(--p-line-height-normal);
}

.p-admin-lesson-editor__blocks-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-control);
}

.p-admin-lesson-editor__block-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-control);
  padding: var(--space-card);
  border: var(--border-width-subtle) solid var(--border-subtle);
  border-radius: var(--radius-card);
  background-color: var(--surface-subtle);
}

.p-admin-lesson-editor__block-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-element);
}

.p-admin-lesson-editor__block-title {
  display: inline-flex;
  align-items: center;
  gap: var(--space-compact);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  font-weight: 700;
  color: var(--text-primary);
}

.p-admin-lesson-editor__block-actions {
  display: flex;
  align-items: center;
  gap: var(--space-compact);
}

.p-admin-lesson-editor__block-fields {
  display: flex;
  flex-direction: column;
  gap: var(--space-element);
}

.p-admin-lesson-editor__block-image {
  display: flex;
  flex-direction: column;
  gap: var(--space-element);
}

.p-admin-lesson-editor__block-image-url {
  display: flex;
  align-items: flex-end;
  gap: var(--space-element);
}

.p-admin-lesson-editor__block-image-url > :first-child {
  flex: 1;
  min-width: 0;
}

.p-admin-lesson-editor__state-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-control);
  padding: var(--space-card);
  border-radius: var(--radius-card);
  background-color: var(--surface-muted);
}

.p-admin-lesson-editor__state-text {
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  color: var(--text-secondary);
}

.p-admin-lesson-editor__feedback {
  padding: var(--space-element) var(--space-control);
  border-radius: var(--radius-chip);
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  line-height: var(--p-line-height-snug);
}

.p-admin-lesson-editor__feedback--success {
  background-color: var(--accent-soft);
  color: var(--text-accent);
}

.p-admin-lesson-editor__feedback--error {
  background-color: var(--status-hard-bg);
  color: var(--status-danger);
}

.p-admin-lesson-editor__footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-element);
  padding-top: var(--space-compact);
}

.p-admin-lesson-editor__footer-left,
.p-admin-lesson-editor__footer-right,
.p-admin-lesson-editor__confirm-delete {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-element);
}

@media (max-width: 768px) {
  .p-admin-lesson-editor__meta-row,
  .p-admin-lesson-editor__slug-row,
  .p-admin-lesson-editor__block-image-url {
    grid-template-columns: minmax(0, 1fr);
    flex-direction: column;
    align-items: stretch;
  }
}
</style>
