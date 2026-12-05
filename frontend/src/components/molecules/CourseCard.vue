<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import coverSample from '@/assets/figma/course-cover-sample.png';
import BaseButton from '@/components/atoms/BaseButton.vue';
import HeadingText from '@/components/atoms/HeadingText.vue';
import TagChip from '@/components/atoms/TagChip.vue';
import { resolveAssetUrl } from '@/composables/api/uploads';

export interface CourseCardProps {
  name: string;
  slug: string;
  description: string;
  thumbnailUrl?: string | null | undefined;
  categories: readonly string[];
  ctaLabel?: string | undefined;
}

const props = withDefaults(defineProps<CourseCardProps>(), {
  thumbnailUrl: null,
  ctaLabel: 'ver curso',
});

const emit = defineEmits<{
  select: [slug: string];
}>();

const hasImageError = ref(false);

watch(
  () => props.thumbnailUrl,
  () => {
    hasImageError.value = false;
  },
);

const resolvedCoverSrc = computed(() => {
  const resolved = resolveAssetUrl(props.thumbnailUrl);
  if (resolved && !hasImageError.value) {
    return resolved;
  }
  return coverSample;
});

const isFallbackCover = computed(() => resolvedCoverSrc.value === coverSample);

const cardClasses = computed(() => [
  'c-course-card',
  {
    'has-fallback-cover': isFallbackCover.value,
    'has-categories': props.categories.length > 0,
  },
]);

function handleImageError(): void {
  hasImageError.value = true;
}

function handleSelect(): void {
  emit('select', props.slug);
}
</script>

<template>
  <article :class="cardClasses" :data-course-slug="props.slug">
    <img
      class="c-course-card__cover"
      :src="resolvedCoverSrc"
      :alt="props.name"
      @error="handleImageError"
    />

    <div class="c-course-card__body">
      <div class="c-course-card__text">
        <HeadingText
          as="h3"
          size="heading"
          weight="medium"
          class="c-course-card__title"
        >
          {{ props.name }}
        </HeadingText>
        <p class="c-course-card__description">
          {{ props.description }}
        </p>
      </div>

      <footer class="c-course-card__footer">
        <ul
          v-if="props.categories.length > 0"
          class="c-course-card__categories"
        >
          <li
            v-for="category in props.categories"
            :key="category"
            class="c-course-card__category-item"
          >
            <TagChip :label="category" />
          </li>
        </ul>

        <BaseButton
          variant="secondary"
          :label="props.ctaLabel"
          class="c-course-card__cta"
          @click="handleSelect"
        />
      </footer>
    </div>
  </article>
</template>

<style scoped>
.c-course-card {
  --card-bg: var(--surface-canvas);
  --card-border: var(--border-subtle);
  --card-border-hover: color-mix(in srgb, var(--accent-primary) 35%, var(--border-subtle));
  --card-radius: var(--radius-card);
  --card-padding: var(--space-card);
  --card-gap: var(--space-card);
  --card-fg: var(--text-primary);

  display: flex;
  flex-direction: column;
  gap: var(--card-gap);
  padding: var(--card-padding);
  border: var(--border-width-subtle) solid var(--card-border);
  border-radius: var(--card-radius);
  background-color: var(--card-bg);
  color: var(--card-fg);
  transition:
    transform var(--duration-ui) var(--ease-hover),
    border-color var(--duration-ui) var(--ease-hover),
    box-shadow var(--duration-ui) var(--ease-hover);
}

.c-course-card:hover {
  transform: translateY(-2px);
  border-color: var(--card-border-hover);
  box-shadow: 0 8px 24px color-mix(in srgb, var(--p-color-black) 6%, transparent);
}

.c-course-card__cover {
  display: block;
  width: 100%;
  aspect-ratio: 382 / 160;
  border-radius: var(--card-radius);
  object-fit: cover;
  background-color: var(--surface-muted);
}

.c-course-card__body {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: var(--space-element);
  flex: 1;
}

.c-course-card__text {
  display: flex;
  flex-direction: column;
  gap: var(--space-element);
}

.c-course-card__description {
  font-size: var(--text-size-body);
  font-weight: 400;
  line-height: var(--p-line-height-normal);
  color: var(--card-fg);
}

.c-course-card__footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-element);
}

.c-course-card__categories {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-compact);
}

.c-course-card__cta {
  flex-shrink: 0;
  margin-left: auto;
}
</style>
