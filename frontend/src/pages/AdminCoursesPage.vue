<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { Plus } from 'kubai-icons-vue/line';
import BaseButton from '@/components/atoms/BaseButton.vue';
import HeadingText from '@/components/atoms/HeadingText.vue';
import AdminShell from '@/components/molecules/AdminShell.vue';
import CourseCard from '@/components/molecules/CourseCard.vue';
import { useGetCategories, useGetCourses } from '@/composables/api';

const SKELETON_COUNT = 3;

const router = useRouter();
const coursesOp = useGetCourses();
const categoriesOp = useGetCategories();

const courses = computed(() => coursesOp.data.value?.courses ?? []);
const categories = computed(() => categoriesOp.data.value?.categories ?? []);

const categoryNameById = computed(() => {
  const map = new Map<number, string>();
  for (const category of categories.value) {
    map.set(category.id, category.name);
  }
  return map;
});

const isLoading = computed(
  () => coursesOp.isLoading.value && coursesOp.data.value === null && coursesOp.error.value === null,
);
const errorMessage = computed(() => coursesOp.error.value?.message ?? null);
const isEmpty = computed(
  () => !coursesOp.isLoading.value && coursesOp.error.value === null && courses.value.length === 0,
);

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

async function loadData(): Promise<void> {
  await Promise.allSettled([coursesOp.execute(), categoriesOp.execute()]);
}

function handleCreateCourse(): void {
  void router.push('/admin/cursos/novo');
}

function handleEditCourse(slug: string): void {
  void router.push(`/admin/cursos/${encodeURIComponent(slug)}`);
}

onMounted(() => {
  void loadData();
});
</script>

<template>
  <AdminShell active-tab="courses">
    <div class="p-admin-courses">
      <header class="p-admin-courses__header">
        <HeadingText as="h1" size="heading">Cursos Existentes</HeadingText>
        <BaseButton
          variant="primary"
          icon-position="left"
          label="adicionar curso"
          @click="handleCreateCourse"
        >
          <template #icon>
            <Plus :size="16" color="currentColor" variant="fill" trigger="parent" />
          </template>
        </BaseButton>
      </header>

      <div
        v-if="isLoading"
        class="p-admin-courses__grid"
        role="status"
        aria-label="Carregando cursos"
      >
        <div
          v-for="index in SKELETON_COUNT"
          :key="index"
          class="p-admin-courses__skeleton"
          aria-hidden="true"
        >
          <div class="p-admin-courses__skeleton-cover" />
          <div class="p-admin-courses__skeleton-line p-admin-courses__skeleton-line--title" />
          <div class="p-admin-courses__skeleton-line" />
        </div>
      </div>

      <div
        v-else-if="errorMessage"
        class="p-admin-courses__feedback"
        role="alert"
      >
        <p>{{ errorMessage }}</p>
        <BaseButton variant="secondary" label="tentar novamente" @click="loadData" />
      </div>

      <div
        v-else-if="isEmpty"
        class="p-admin-courses__empty"
      >
        <p class="p-admin-courses__empty-text">Nenhum curso cadastrado.</p>
      </div>

      <div v-else class="p-admin-courses__grid">
        <CourseCard
          v-for="course in courses"
          :key="course.id"
          :name="course.name"
          :slug="course.slug"
          :description="course.description"
          :thumbnail-url="course.thumbnailUrl"
          :categories="resolveCourseCategories(course.categoryIds)"
          cta-label="editar curso"
          @select="handleEditCourse"
        />
      </div>
    </div>
  </AdminShell>
</template>

<style scoped>
.p-admin-courses {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
}

.p-admin-courses__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-control);
}

.p-admin-courses__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-card);
}

.p-admin-courses__skeleton {
  display: flex;
  flex-direction: column;
  gap: var(--space-element);
  padding: var(--space-card);
  border: var(--border-width-subtle) solid var(--border-subtle);
  border-radius: var(--radius-card);
  background-color: var(--surface-canvas);
}

.p-admin-courses__skeleton-cover {
  width: 100%;
  aspect-ratio: 382 / 160;
  border-radius: var(--radius-card);
  background-color: var(--surface-muted);
}

.p-admin-courses__skeleton-line {
  height: 16px;
  border-radius: var(--radius-chip);
  background-color: var(--surface-muted);
}

.p-admin-courses__skeleton-line--title {
  width: 65%;
  height: 22px;
}

.p-admin-courses__feedback {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-control);
  padding: var(--space-control);
  border-radius: var(--radius-card);
  background-color: var(--status-hard-bg);
  color: var(--status-danger);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
}

.p-admin-courses__empty {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-feature);
  border: var(--border-width-subtle) solid var(--border-subtle);
  border-radius: var(--radius-card);
  background-color: var(--surface-subtle);
}

.p-admin-courses__empty-text {
  color: var(--text-secondary);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
}

@media (max-width: 1100px) {
  .p-admin-courses__grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 680px) {
  .p-admin-courses__grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
