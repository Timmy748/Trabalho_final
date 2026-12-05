<script setup lang="ts">
import { computed, useSlots } from 'vue';
import { RouterLink } from 'vue-router';

const props = withDefaults(
  defineProps<{
    label: string;
    to: string;
    active?: boolean;
  }>(),
  {
    active: false,
  },
);

defineSlots<{
  default?: () => unknown;
  icon?: () => unknown;
}>();

const slots = useSlots();
const hasIcon = computed(() => Boolean(slots.icon));
const linkClasses = computed(() => [
  'c-nav-link',
  {
    'is-active': props.active,
    'has-icon': hasIcon.value,
  },
]);
</script>

<template>
  <RouterLink
    :to="props.to"
    :class="linkClasses"
    :aria-current="props.active ? 'page' : undefined"
    data-kubai-trigger
  >
    <span v-if="hasIcon" class="c-nav-link__icon" aria-hidden="true">
      <slot name="icon" />
    </span>
    <span class="c-nav-link__label">
      <slot>{{ props.label }}</slot>
    </span>
  </RouterLink>
</template>

<style scoped>
.c-nav-link {
  --link-fg: var(--text-primary);
  --link-opacity: 0.65;
  --link-gap: var(--space-compact);

  display: inline-flex;
  align-items: center;
  gap: var(--link-gap);
  padding: var(--space-element);
  color: var(--link-fg);
  opacity: var(--link-opacity);
  font-size: var(--text-size-body);
  font-weight: 500;
  line-height: var(--p-line-height-tight);
  text-decoration: none;
  transition:
    color var(--duration-ui) var(--ease-hover),
    opacity var(--duration-ui) var(--ease-hover);
}

.c-nav-link:hover,
.c-nav-link.is-active {
  --link-fg: var(--text-accent);
  --link-opacity: 1;
}

.c-nav-link__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.c-nav-link__label {
  display: inline-flex;
  align-items: center;
}
</style>
