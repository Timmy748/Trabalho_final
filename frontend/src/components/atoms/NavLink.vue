<script setup lang="ts">
import { computed } from 'vue';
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

const linkClasses = computed(() => ['c-nav-link', { 'is-active': props.active }]);
</script>

<template>
  <RouterLink
    :to="props.to"
    :class="linkClasses"
    :aria-current="props.active ? 'page' : undefined"
  >
    <slot>{{ props.label }}</slot>
  </RouterLink>
</template>

<style scoped>
.c-nav-link {
  --link-fg: var(--text-primary);

  display: inline-flex;
  align-items: center;
  padding: var(--space-element);
  color: var(--link-fg);
  font-size: var(--text-size-body);
  font-weight: 500;
  line-height: var(--p-line-height-tight);
  text-decoration: none;
  transition: color 140ms var(--ease-hover);
}

.c-nav-link:hover,
.c-nav-link.is-active {
  --link-fg: var(--text-accent);
}
</style>
