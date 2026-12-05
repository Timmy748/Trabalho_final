<script setup lang="ts">
import { computed } from 'vue';
import { Diamond, Hexagon, Pentagon } from 'kubai-icons-vue/line';
import type { KubaiIconComponent } from 'kubai-icons-vue/line';
import { toDifficultyVariant, type DifficultyVariant } from '@/utils/formatters';

const props = withDefaults(
  defineProps<{
    difficulty: string;
    showLabel?: boolean;
  }>(),
  {
    showLabel: true,
  },
);

const ICON_BY_VARIANT: Record<DifficultyVariant, KubaiIconComponent> = {
  easy: Diamond,
  medium: Pentagon,
  hard: Hexagon,
};

const variant = computed<DifficultyVariant>(() => toDifficultyVariant(props.difficulty));
const badgeIcon = computed<KubaiIconComponent>(() => ICON_BY_VARIANT[variant.value]);
const badgeClasses = computed(() => [
  'c-difficulty-badge',
  `is-${variant.value}`,
  { 'has-label': props.showLabel },
]);
</script>

<template>
  <span
    :class="badgeClasses"
    :aria-label="props.showLabel ? undefined : props.difficulty"
    data-kubai-trigger
  >
    <component
      :is="badgeIcon"
      class="c-difficulty-badge__icon"
      :size="16"
      color="currentColor"
      variant="fill"
      trigger="parent"
    />
    <span v-if="props.showLabel" class="c-difficulty-badge__label">
      {{ props.difficulty }}
    </span>
  </span>
</template>

<style scoped>
.c-difficulty-badge {
  --badge-bg: var(--status-easy-bg);
  --badge-fg: var(--status-easy-fg);
  --badge-radius: var(--radius-chip);
  --badge-pad: var(--space-compact);
  --badge-gap: var(--space-compact);

  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--badge-gap);
  padding: var(--badge-pad);
  border-radius: var(--badge-radius);
  background-color: var(--badge-bg);
  color: var(--badge-fg);
  font-size: var(--text-size-caption);
  font-weight: 500;
  line-height: var(--p-line-height-tight);
}

.c-difficulty-badge.is-easy {
  --badge-bg: var(--status-easy-bg);
  --badge-fg: var(--status-easy-fg);
}

.c-difficulty-badge.is-medium {
  --badge-bg: var(--status-medium-bg);
  --badge-fg: var(--status-medium-fg);
}

.c-difficulty-badge.is-hard {
  --badge-bg: var(--status-hard-bg);
  --badge-fg: var(--status-hard-fg);
}

.c-difficulty-badge__icon {
  flex-shrink: 0;
}
</style>
