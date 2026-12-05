<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    label: string;
    tone?: 'default' | 'strong';
    active?: boolean;
    interactive?: boolean;
  }>(),
  {
    tone: 'default',
    active: false,
    interactive: false,
  },
);

const emit = defineEmits<{
  click: [event: MouseEvent];
}>();

const chipClasses = computed(() => [
  'c-tag-chip',
  {
    'is-strong': props.tone === 'strong',
    'is-active': props.active,
    'is-interactive': props.interactive,
  },
]);

function handleClick(event: MouseEvent): void {
  if (props.interactive) {
    emit('click', event);
  }
}
</script>

<template>
  <component
    :is="props.interactive ? 'button' : 'span'"
    :type="props.interactive ? 'button' : undefined"
    :aria-pressed="props.interactive ? props.active : undefined"
    :class="chipClasses"
    @click="handleClick"
  >
    <span class="c-tag-chip__label">{{ props.label }}</span>
  </component>
</template>

<style scoped>
.c-tag-chip {
  --tag-bg: var(--surface-muted);
  --tag-fg: var(--text-primary);
  --tag-radius: var(--radius-badge);
  --tag-pad: var(--space-compact);

  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  padding: var(--tag-pad);
  border-radius: var(--tag-radius);
  background-color: var(--tag-bg);
  color: var(--tag-fg);
  font-size: var(--text-size-caption);
  font-weight: 500;
  line-height: var(--p-line-height-tight);
  white-space: nowrap;
  border: none;
  transition:
    background-color var(--duration-micro) var(--ease-hover),
    color var(--duration-micro) var(--ease-hover);
}

.c-tag-chip.is-strong {
  --tag-bg: var(--surface-strong);
}

.c-tag-chip.is-active {
  --tag-bg: var(--accent-primary);
  --tag-fg: var(--text-on-accent);
}

.c-tag-chip.is-interactive {
  cursor: pointer;
}
</style>
