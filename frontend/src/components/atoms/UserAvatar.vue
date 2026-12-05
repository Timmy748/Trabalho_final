<script setup lang="ts">
import { computed } from 'vue';
import { User } from 'kubai-icons-vue/line';

const props = withDefaults(
  defineProps<{
    src?: string | null;
    alt?: string;
    username?: string;
  }>(),
  {
    src: null,
    alt: '',
    username: '',
  },
);

const hasImage = computed(() => Boolean(props.src?.trim()));
const resolvedAlt = computed(() => props.alt || props.username || 'Avatar');
const avatarClasses = computed(() => [
  'c-user-avatar',
  hasImage.value ? 'has-image' : 'is-fallback',
]);
</script>

<template>
  <span
    :class="avatarClasses"
    :role="hasImage ? undefined : 'img'"
    :aria-label="hasImage ? undefined : resolvedAlt"
    data-kubai-trigger
  >
    <img
      v-if="hasImage"
      class="c-user-avatar__image"
      :src="props.src ?? undefined"
      :alt="resolvedAlt"
    />
    <User
      v-else
      class="c-user-avatar__icon"
      :size="24"
      color="currentColor"
      variant="fill"
      trigger="parent"
    />
  </span>
</template>

<style scoped>
.c-user-avatar {
  --avatar-bg: var(--surface-canvas);
  --avatar-fg: var(--text-primary);
  --avatar-radius: var(--radius-card);

  display: inline-flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: var(--avatar-radius);
  background-color: var(--avatar-bg);
  color: var(--avatar-fg);
}

.c-user-avatar.is-fallback {
  padding: var(--space-element);
}

.c-user-avatar__image {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.c-user-avatar__icon {
  flex-shrink: 0;
}
</style>
