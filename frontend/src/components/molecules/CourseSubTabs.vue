<script setup lang="ts">
import type { Component } from 'vue';
import { BookOpen, Info, Layers } from 'kubai-icons-vue/line';

export type CourseSubTab = 'general' | 'categories' | 'modules';

export interface CourseSubTabsProps {
  modelValue: CourseSubTab;
}

interface CourseSubTabOption {
  id: CourseSubTab;
  label: string;
  icon: Component;
}

const TABS: readonly CourseSubTabOption[] = [
  { id: 'general', label: 'informacoes gerais', icon: Info },
  { id: 'categories', label: 'categorias', icon: Layers },
  { id: 'modules', label: 'modulos', icon: BookOpen },
];

const props = defineProps<CourseSubTabsProps>();

const emit = defineEmits<{
  'update:modelValue': [value: CourseSubTab];
}>();

function selectTab(tabId: CourseSubTab): void {
  emit('update:modelValue', tabId);
}
</script>

<template>
  <div class="c-course-sub-tabs" role="tablist" aria-label="Seções do curso">
    <button
      v-for="tab in TABS"
      :key="tab.id"
      type="button"
      role="tab"
      class="c-course-sub-tabs__tab"
      :class="{ 'is-active': props.modelValue === tab.id }"
      :aria-selected="props.modelValue === tab.id"
      data-kubai-trigger
      @click="selectTab(tab.id)"
    >
      <span class="c-course-sub-tabs__icon" aria-hidden="true">
        <component
          :is="tab.icon"
          :size="16"
          color="currentColor"
          variant="fill"
          trigger="parent"
        />
      </span>
      <span class="c-course-sub-tabs__label">{{ tab.label }}</span>
    </button>
  </div>
</template>

<style scoped>
.c-course-sub-tabs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-card);
}

.c-course-sub-tabs__tab {
  --subtab-fg: var(--text-primary);
  --subtab-opacity: 0.68;

  display: inline-flex;
  align-items: center;
  gap: var(--space-compact);
  padding: var(--space-compact) var(--space-tight);
  border: 0;
  background: transparent;
  color: var(--subtab-fg);
  opacity: var(--subtab-opacity);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  font-weight: 500;
  line-height: var(--p-line-height-tight);
  white-space: nowrap;
  cursor: pointer;
  transition:
    color var(--duration-ui) var(--ease-hover),
    opacity var(--duration-ui) var(--ease-hover);
}

.c-course-sub-tabs__tab:hover,
.c-course-sub-tabs__tab.is-active {
  --subtab-fg: var(--text-accent);
  --subtab-opacity: 1;
}

.c-course-sub-tabs__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.c-course-sub-tabs__label {
  display: inline-flex;
  align-items: center;
}
</style>
