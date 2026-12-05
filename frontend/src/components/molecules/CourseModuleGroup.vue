<script setup lang="ts">
import { computed } from 'vue';
import LessonListItem from '@/components/molecules/LessonListItem.vue';
import { formatReadingMinutes } from '@/utils/formatters';

export interface CourseModuleLesson {
  readonly id: number;
  readonly title: string;
  readonly slug: string;
  readonly difficulty: string;
  readonly isFree: boolean;
  readonly completed?: boolean | undefined;
  readonly active?: boolean | undefined;
  readonly readingDuration?: number | undefined;
  readonly thumbnailUrl?: string | null | undefined;
}

export type CourseModuleLayout = 'default' | 'one-column';

export interface CourseModuleGroupProps {
  title: string;
  lessons: readonly CourseModuleLesson[];
  layout?: CourseModuleLayout | undefined;
  activeLessonSlug?: string | undefined;
}

const props = withDefaults(defineProps<CourseModuleGroupProps>(), {
  layout: 'default',
  activeLessonSlug: undefined,
});

const emit = defineEmits<{
  selectLesson: [slug: string];
}>();

const groupClasses = computed(() => [
  'c-module-group',
  props.layout === 'one-column' ? 'is-one-column' : 'is-default',
]);

const isOneColumn = computed(() => props.layout === 'one-column');

function formatDurationLabel(readingDuration?: number): string | null {
  if (readingDuration === undefined || readingDuration <= 0) {
    return null;
  }
  return formatReadingMinutes(readingDuration);
}
</script>

<template>
  <section :class="groupClasses">
    <div class="c-module-group__header">
      <h3 class="c-module-group__title">{{ title }}</h3>
    </div>
    <ul class="c-module-group__lessons">
      <li
        v-for="lesson in lessons"
        :key="lesson.id"
        class="c-module-group__lesson"
      >
        <LessonListItem
          :title="lesson.title"
          :slug="lesson.slug"
          :difficulty="lesson.difficulty"
          :thumbnail-url="lesson.thumbnailUrl ?? null"
          :active="lesson.slug === activeLessonSlug || Boolean(lesson.active)"
          :completed="Boolean(lesson.completed)"
          :duration-label="formatDurationLabel(lesson.readingDuration)"
          :compact="isOneColumn"
          @select="emit('selectLesson', $event)"
        />
      </li>
    </ul>
  </section>
</template>

<style scoped>
.c-module-group {
  width: 100%;
}

.c-module-group.is-default {
  display: grid;
  grid-template-columns: minmax(140px, 200px) minmax(0, 1fr);
  gap: var(--space-feature);
  align-items: start;
}

.c-module-group.is-one-column {
  display: flex;
  flex-direction: column;
  gap: var(--space-control);
}

.c-module-group__header {
  min-width: 0;
}

.c-module-group.is-default .c-module-group__header {
  position: sticky;
  top: var(--space-control);
  padding-top: var(--space-compact);
}

.c-module-group__title {
  color: var(--text-primary);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  font-weight: 500;
  line-height: var(--p-line-height-snug);
}

.c-module-group__lessons {
  display: flex;
  flex-direction: column;
  gap: 0;
  min-width: 0;
}

.c-module-group__lesson {
  width: 100%;
}

@media (max-width: 720px) {
  .c-module-group.is-default {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-control);
  }

  .c-module-group.is-default .c-module-group__header {
    position: static;
    padding-top: 0;
  }
}
</style>
