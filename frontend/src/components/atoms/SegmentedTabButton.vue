<script setup lang="ts">
export interface SegmentedTabButtonProps {
  label: string;
  active?: boolean | undefined;
}

withDefaults(defineProps<SegmentedTabButtonProps>(), {
  active: false,
});

const emit = defineEmits<{
  select: [];
}>();
</script>

<template>
  <button
    type="button"
    class="c-segmented-tab"
    :class="{ 'is-active': active }"
    :aria-pressed="active"
    @click="emit('select')"
  >
    {{ label }}
  </button>
</template>

<style scoped>
.c-segmented-tab {
  --tab-bg: transparent;
  --tab-fg: var(--text-primary);
  --tab-radius: var(--radius-control);

  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-element) var(--space-control);
  border: 0;
  border-radius: var(--tab-radius);
  background-color: var(--tab-bg);
  color: var(--tab-fg);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  font-weight: 500;
  line-height: var(--p-line-height-snug);
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color var(--duration-ui) var(--ease-out-quart),
    color var(--duration-ui) var(--ease-out-quart),
    transform var(--duration-micro) var(--ease-out-expo);
}

.c-segmented-tab:hover:not(.is-active) {
  --tab-bg: var(--surface-subtle);
}

.c-segmented-tab:active {
  transform: scale(0.97);
}

.c-segmented-tab.is-active {
  --tab-bg: var(--surface-canvas);
  font-weight: 700;
}
</style>
