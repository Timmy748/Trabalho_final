<script setup lang="ts">
import { computed } from 'vue';
import BaseButton from '@/components/atoms/BaseButton.vue';
import HeadingText from '@/components/atoms/HeadingText.vue';
import TagChip from '@/components/atoms/TagChip.vue';

export interface ContinueCourseCardProps {
  courseName: string;
  courseSlug: string;
  lessonTitle: string;
  lessonSlug: string;
  description: string;
  completionPercentage?: number | undefined;
}

const props = withDefaults(defineProps<ContinueCourseCardProps>(), {
  completionPercentage: undefined,
});

const emit = defineEmits<{
  continue: [lessonSlug: string];
}>();

const hasProgress = computed(() => props.completionPercentage !== undefined);

const clampedCompletion = computed(() => {
  if (props.completionPercentage === undefined || !Number.isFinite(props.completionPercentage)) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round(props.completionPercentage)));
});

const cardClasses = computed(() => [
  'c-continue-card',
  {
    'has-progress': hasProgress.value,
  },
]);

function handleContinue(): void {
  emit('continue', props.lessonSlug);
}
</script>

<template>
  <article :class="cardClasses" :data-course-slug="props.courseSlug">
    <div class="c-continue-card__body">
      <div class="c-continue-card__content">
        <header class="c-continue-card__header">
          <HeadingText
            as="h2"
            size="heading"
            weight="medium"
            class="c-continue-card__title"
          >
            Continuar Estudando - {{ props.courseName }}
          </HeadingText>
          <TagChip
            :label="props.lessonTitle"
            tone="strong"
            class="c-continue-card__lesson-chip"
          />
        </header>
        <p class="c-continue-card__description">
          {{ props.description }}
        </p>
      </div>

      <footer class="c-continue-card__actions">
        <div
          v-if="hasProgress"
          class="c-continue-card__progress"
          role="progressbar"
          :aria-valuenow="clampedCompletion"
          aria-valuemin="0"
          aria-valuemax="100"
        >
          <div class="c-continue-card__progress-track">
            <div
              class="c-continue-card__progress-fill"
              :style="{ width: `${clampedCompletion}%` }"
            />
          </div>
          <span class="c-continue-card__progress-label">{{ clampedCompletion }}%</span>
        </div>

        <BaseButton
          variant="primary"
          label="continuar"
          class="c-continue-card__cta"
          @click="handleContinue"
        />
      </footer>
    </div>
  </article>
</template>

<style scoped>
.c-continue-card {
  --card-bg: var(--surface-muted);
  --card-border: var(--surface-muted);
  --card-radius: var(--radius-card);
  --card-padding: var(--space-card);
  --card-gap: var(--space-element);
  --card-fg: var(--text-primary);

  display: flex;
  flex-direction: column;
  padding: var(--card-padding);
  border: var(--border-width-subtle) solid var(--card-border);
  border-radius: var(--card-radius);
  background-color: var(--card-bg);
  color: var(--card-fg);
  transition:
    background-color var(--duration-ui) var(--ease-hover),
    border-color var(--duration-ui) var(--ease-hover);
}

.c-continue-card__body {
  display: flex;
  flex-direction: column;
  gap: var(--card-gap);
}

.c-continue-card__content {
  display: flex;
  flex-direction: column;
  gap: var(--card-gap);
}

.c-continue-card__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-card);
}

.c-continue-card__description {
  font-size: var(--text-size-body);
  font-weight: 400;
  line-height: var(--p-line-height-normal);
  color: var(--card-fg);
}

.c-continue-card__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-element);
}

.c-continue-card__progress {
  display: flex;
  align-items: center;
  gap: var(--space-compact);
  flex: 1;
  min-width: 140px;
  max-width: 280px;
  margin-right: auto;
}

.c-continue-card__progress-track {
  flex: 1;
  height: 6px;
  overflow: hidden;
  border-radius: var(--radius-control);
  background-color: var(--surface-strong);
}

.c-continue-card__progress-fill {
  height: 100%;
  border-radius: var(--radius-control);
  background-color: var(--accent-primary);
  transition: width var(--duration-panel) var(--ease-out-expo);
}

.c-continue-card__progress-label {
  font-size: var(--text-size-caption);
  font-weight: 500;
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
}

.c-continue-card__cta {
  flex-shrink: 0;
}
</style>
