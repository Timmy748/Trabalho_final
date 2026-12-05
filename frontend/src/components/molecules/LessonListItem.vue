<script setup lang="ts">
import { computed } from 'vue';
import { Check, Video } from 'kubai-icons-vue/line';
import courseCoverSample from '@/assets/figma/course-cover-sample.png';
import DifficultyBadge from '@/components/atoms/DifficultyBadge.vue';
import { resolveAssetUrl } from '@/composables/api/uploads';

export interface LessonListItemProps {
  title: string;
  slug: string;
  difficulty: string;
  thumbnailUrl?: string | null | undefined;
  active?: boolean | undefined;
  completed?: boolean | undefined;
  durationLabel?: string | null | undefined;
  compact?: boolean | undefined;
}

const props = withDefaults(defineProps<LessonListItemProps>(), {
  thumbnailUrl: null,
  active: false,
  completed: false,
  durationLabel: null,
  compact: false,
});

const emit = defineEmits<{
  select: [slug: string];
}>();

const resolvedThumbnail = computed(() => resolveAssetUrl(props.thumbnailUrl) ?? courseCoverSample);

const itemClasses = computed(() => [
  'c-lesson-item',
  {
    'is-active': props.active,
    'is-completed': props.completed,
    'is-compact': props.compact,
  },
]);
</script>

<template>
  <button
    type="button"
    :class="itemClasses"
    :aria-current="active ? 'true' : undefined"
    data-kubai-trigger
    @click="emit('select', slug)"
  >
    <span class="c-lesson-item__main">
      <span class="c-lesson-item__thumbnail">
        <img
          class="c-lesson-item__thumbnail-image"
          :src="resolvedThumbnail"
          :alt="title"
        />
        <span
          v-if="completed"
          class="c-lesson-item__status-overlay is-completed"
          aria-hidden="true"
        >
          <Check
            :size="16"
            color="currentColor"
            variant="fill"
            trigger="parent"
            class="c-lesson-item__status-icon"
          />
        </span>
        <span
          v-else
          class="c-lesson-item__status-badge is-video"
          aria-hidden="true"
        >
          <Video
            :size="12"
            color="currentColor"
            variant="fill"
            trigger="parent"
            class="c-lesson-item__status-icon"
          />
        </span>
      </span>
      <span class="c-lesson-item__content">
        <span class="c-lesson-item__title">{{ title }}</span>
        <span v-if="durationLabel" class="c-lesson-item__duration">{{ durationLabel }}</span>
      </span>
    </span>
    <DifficultyBadge
      :difficulty="difficulty"
      :show-label="false"
      class="c-lesson-item__difficulty"
    />
  </button>
</template>

<style scoped>
.c-lesson-item {
  --item-bg: transparent;
  --item-fg: var(--text-primary);
  --item-radius: var(--radius-chip);
  --item-pad-y: var(--space-compact);
  --item-pad-x: var(--space-compact);

  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-element);
  width: 100%;
  padding: var(--item-pad-y) var(--item-pad-x);
  border: 0;
  border-radius: var(--item-radius);
  background-color: var(--item-bg);
  color: var(--item-fg);
  font-family: var(--font-sans);
  text-align: left;
  cursor: pointer;
  transition:
    background-color 140ms var(--ease-hover),
    color 140ms var(--ease-hover),
    transform var(--duration-micro) var(--ease-out-expo);
}

.c-lesson-item:hover:not(.is-active) {
  --item-bg: var(--surface-subtle);
}

.c-lesson-item:active {
  transform: scale(0.99);
}

.c-lesson-item.is-active {
  --item-bg: var(--accent-soft);
  --item-fg: var(--text-accent);
}

.c-lesson-item.is-compact {
  --item-pad-y: var(--space-tight);
  --item-pad-x: var(--space-compact);
  gap: var(--space-compact);
}

.c-lesson-item__main {
  display: flex;
  align-items: center;
  gap: var(--space-element);
  min-width: 0;
  flex: 1;
}

.c-lesson-item.is-compact .c-lesson-item__main {
  gap: var(--space-compact);
}

.c-lesson-item__thumbnail {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 72px;
  height: 40px;
  flex-shrink: 0;
  overflow: hidden;
  border-radius: var(--radius-chip);
  background-color: var(--surface-muted);
}

.c-lesson-item__thumbnail-image {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.c-lesson-item.is-completed .c-lesson-item__thumbnail-image {
  opacity: 0.78;
}

.c-lesson-item__status-overlay {
  position: absolute;
  inset: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background-color: var(--surface-overlay);
  color: var(--text-on-accent);
}

.c-lesson-item__status-badge {
  position: absolute;
  right: var(--space-tight);
  bottom: var(--space-tight);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px;
  border-radius: var(--radius-badge);
  background-color: var(--surface-overlay);
  color: var(--text-on-accent);
}

.c-lesson-item__status-icon {
  flex-shrink: 0;
}

.c-lesson-item__content {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.c-lesson-item__title {
  width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--text-size-body);
  font-weight: 400;
  line-height: var(--p-line-height-tight);
}

.c-lesson-item.is-active .c-lesson-item__title {
  font-weight: 500;
}

.c-lesson-item__duration {
  font-size: var(--text-size-caption);
  line-height: var(--p-line-height-snug);
  color: var(--text-secondary);
}

.c-lesson-item.is-active .c-lesson-item__duration {
  color: var(--text-accent);
}

.c-lesson-item__difficulty {
  flex-shrink: 0;
}
</style>
