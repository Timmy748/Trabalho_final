<script setup lang="ts">
import { computed } from 'vue';
import { MonitorSmartphone, Moon, Sun } from 'kubai-icons-vue/line';
import type { ThemePreference } from '@/composables/theme/useThemePreference';

export interface ThemeOptionPillProps {
  theme: ThemePreference;
  label: string;
  active?: boolean | undefined;
}

const props = withDefaults(defineProps<ThemeOptionPillProps>(), {
  active: false,
});

const emit = defineEmits<{
  select: [theme: ThemePreference];
}>();

const ICON_BY_THEME = {
  light: Sun,
  dark: Moon,
  system: MonitorSmartphone,
} as const;

const iconComponent = computed(() => ICON_BY_THEME[props.theme]);
</script>

<template>
  <button
    type="button"
    class="c-theme-pill"
    :class="{ 'is-active': active }"
    :aria-pressed="active"
    data-kubai-trigger
    @click="emit('select', theme)"
  >
    <component
      :is="iconComponent"
      :size="24"
      color="currentColor"
      variant="fill"
      trigger="parent"
      class="c-theme-pill__icon"
    />
    <span class="c-theme-pill__label">{{ label }}</span>
  </button>
</template>

<style scoped>
.c-theme-pill {
  --pill-bg: var(--surface-muted);
  --pill-fg: var(--text-primary);
  --pill-radius: var(--radius-control);

  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--p-space-10);
  padding: var(--space-control);
  border: 0;
  border-radius: var(--pill-radius);
  background-color: var(--pill-bg);
  color: var(--pill-fg);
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

.c-theme-pill:hover:not(.is-active) {
  --pill-bg: var(--surface-strong);
}

.c-theme-pill:active {
  transform: scale(0.96);
}

.c-theme-pill.is-active {
  --pill-bg: var(--accent-primary);
  --pill-fg: var(--text-on-accent);
  font-weight: 700;
}

.c-theme-pill__icon {
  flex-shrink: 0;
}
</style>
