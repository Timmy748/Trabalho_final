<script setup lang="ts">
import { onMounted, watch } from 'vue';
import { RouterView } from 'vue-router';
import { useAuthSession } from '@/composables/api';
import {
  useThemePreference,
  type ThemePreference,
} from '@/composables/theme/useThemePreference';

const session = useAuthSession();
const { setThemePreference } = useThemePreference();

function parseThemePreference(value: unknown): ThemePreference | null {
  if (value === 'light' || value === 'dark' || value === 'system') {
    return value;
  }
  return null;
}

watch(
  () => session.user.value?.preferences,
  (preferences) => {
    if (!preferences) {
      return;
    }
    const savedTheme = parseThemePreference(preferences.theme);
    if (savedTheme !== null) {
      setThemePreference(savedTheme);
    }
  },
  { immediate: true },
);

onMounted(() => {
  void session.bootstrapSession();
});
</script>

<template>
  <RouterView v-slot="{ Component, route }">
    <Transition name="page-fade" mode="out-in">
      <component :is="Component" :key="route.path" />
    </Transition>
  </RouterView>
</template>

<style scoped>
.page-fade-enter-active {
  transition: opacity var(--duration-ui) var(--ease-out-expo);
}

.page-fade-leave-active {
  transition: opacity var(--duration-micro) var(--ease-out-expo);
}

.page-fade-enter-from,
.page-fade-leave-to {
  opacity: 0;
}
</style>
