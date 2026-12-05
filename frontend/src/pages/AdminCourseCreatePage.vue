<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ChevronLeft, Plus } from 'kubai-icons-vue/line';
import BaseButton from '@/components/atoms/BaseButton.vue';
import BaseInput from '@/components/atoms/BaseInput.vue';
import BaseTextarea from '@/components/atoms/BaseTextarea.vue';
import HeadingText from '@/components/atoms/HeadingText.vue';
import TagChip from '@/components/atoms/TagChip.vue';
import AdminShell from '@/components/molecules/AdminShell.vue';
import AvatarDropzone from '@/components/molecules/AvatarDropzone.vue';
import {
  resolveAssetUrl,
  useGetCategories,
  usePostCourse,
  usePostUploadImage,
} from '@/composables/api';
import { isApiClientError } from '@/types/api';

const router = useRouter();
const categoriesOp = useGetCategories();
const createCourseOp = usePostCourse();
const uploadImageOp = usePostUploadImage();

const name = ref('');
const description = ref('');
const slug = ref('');
const slugTouched = ref(false);
const thumbnailUrl = ref<string | null>(null);
const thumbnailPreviewDataUrl = ref<string | null>(null);
const thumbnailUploadError = ref<string | null>(null);
const selectedCategoryIds = ref<number[]>([]);
const nameError = ref<string | null>(null);
const descriptionError = ref<string | null>(null);
const submitError = ref<string | null>(null);

const categories = computed(() => categoriesOp.data.value?.categories ?? []);
const isUploadingThumbnail = computed(() => uploadImageOp.isLoading.value);
const isSubmitting = computed(() => createCourseOp.isLoading.value);
const resolvedThumbnailPreview = computed(
  () => thumbnailPreviewDataUrl.value ?? resolveAssetUrl(thumbnailUrl.value),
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

watch(name, (nextName) => {
  if (nameError.value) {
    nameError.value = null;
  }
  if (submitError.value) {
    submitError.value = null;
  }
  if (!slugTouched.value) {
    slug.value = slugify(nextName);
  }
});

watch(description, () => {
  if (descriptionError.value) {
    descriptionError.value = null;
  }
  if (submitError.value) {
    submitError.value = null;
  }
});

function handleSlugUpdate(nextSlug: string): void {
  slugTouched.value = nextSlug.trim().length > 0;
  slug.value = nextSlug;
  if (submitError.value) {
    submitError.value = null;
  }
}

function toggleCategory(categoryId: number): void {
  if (selectedCategoryIds.value.includes(categoryId)) {
    selectedCategoryIds.value = selectedCategoryIds.value.filter((id) => id !== categoryId);
    return;
  }
  selectedCategoryIds.value = [...selectedCategoryIds.value, categoryId];
}

async function handleThumbnailSelected(file: File): Promise<void> {
  thumbnailUploadError.value = null;
  submitError.value = null;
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

function handleBack(): void {
  void router.push('/admin/cursos');
}

async function handleSubmit(): Promise<void> {
  if (isSubmitting.value || isUploadingThumbnail.value) {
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

  submitError.value = null;

  try {
    const created = await createCourseOp.execute({
      name: trimmedName,
      description: trimmedDescription,
      ...(trimmedSlug.length > 0 ? { slug: trimmedSlug } : {}),
      ...(thumbnailUrl.value !== null ? { thumbnail_url: thumbnailUrl.value } : {}),
      ...(selectedCategoryIds.value.length > 0
        ? { category_ids: selectedCategoryIds.value }
        : {}),
    });
    await router.push(`/admin/cursos/${encodeURIComponent(created.slug)}`);
  } catch (error: unknown) {
    submitError.value = isApiClientError(error)
      ? error.message
      : 'Não foi possível criar o curso.';
  }
}

onMounted(() => {
  void categoriesOp.execute().catch(() => undefined);
});
</script>

<template>
  <AdminShell active-tab="courses">
    <div class="p-admin-course-create">
      <HeadingText as="h1" size="heading">Adicionar curso</HeadingText>

      <form class="p-admin-course-create__form" @submit.prevent="handleSubmit">
        <AvatarDropzone
          label="Selecionar capa do curso"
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
          placeholder="Digite o nome do curso"
          :error="nameError"
        />

        <BaseTextarea
          v-model="description"
          label="descricao"
          placeholder="Descreva o curso"
          :rows="5"
          :error="descriptionError"
        />

        <BaseInput
          :model-value="slug"
          label="slug"
          placeholder="ex: vue-moderno"
          @update:model-value="handleSlugUpdate"
        />

        <div v-if="categories.length > 0" class="p-admin-course-create__categories">
          <span class="p-admin-course-create__categories-label">categorias</span>
          <div class="p-admin-course-create__categories-list">
            <TagChip
              v-for="category in categories"
              :key="category.id"
              :label="category.name"
              :interactive="true"
              :active="selectedCategoryIds.includes(category.id)"
              @click="toggleCategory(category.id)"
            />
          </div>
        </div>

        <p
          v-if="submitError"
          class="p-admin-course-create__error"
          role="alert"
        >
          {{ submitError }}
        </p>

        <footer class="p-admin-course-create__footer">
          <BaseButton
            variant="tertiary"
            icon-position="left"
            label="voltar"
            @click="handleBack"
          >
            <template #icon>
              <ChevronLeft :size="16" color="currentColor" variant="fill" trigger="parent" />
            </template>
          </BaseButton>

          <BaseButton
            type="submit"
            variant="primary"
            label="criar"
            :loading="isSubmitting"
            :disabled="isUploadingThumbnail"
          >
            <template #icon>
              <Plus :size="16" color="currentColor" variant="fill" trigger="parent" />
            </template>
          </BaseButton>
        </footer>
      </form>
    </div>
  </AdminShell>
</template>

<style scoped>
.p-admin-course-create {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
  max-width: 680px;
}

.p-admin-course-create__form {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
}

.p-admin-course-create__categories {
  display: flex;
  flex-direction: column;
  gap: var(--space-compact);
}

.p-admin-course-create__categories-label {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  line-height: var(--p-line-height-snug);
  color: var(--text-secondary);
}

.p-admin-course-create__categories-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-compact);
}

.p-admin-course-create__error {
  padding: var(--space-element) var(--space-control);
  border-radius: var(--radius-chip);
  background-color: var(--status-hard-bg);
  color: var(--status-danger);
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
}

.p-admin-course-create__footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-control);
}
</style>
