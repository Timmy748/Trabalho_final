<script setup lang="ts">
import { computed } from 'vue';
import SegmentedTabButton from '@/components/atoms/SegmentedTabButton.vue';

export type ContentMode = 'video' | 'text';

export interface ContentSwitchProps {
  modelValue: ContentMode;
  hasVideo?: boolean | undefined;
}

const props = withDefaults(defineProps<ContentSwitchProps>(), {
  hasVideo: true,
});

const emit = defineEmits<{
  'update:modelValue': [value: ContentMode];
}>();

const switchClasses = computed(() => [
  'c-content-switch',
  props.modelValue === 'video' ? 'is-video' : 'is-text',
  { 'has-no-video': !props.hasVideo },
]);

function selectMode(mode: ContentMode) {
  if (mode !== props.modelValue) {
    emit('update:modelValue', mode);
  }
}
</script>

<template>
  <div
    :class="switchClasses"
    role="group"
    aria-label="Modo de conteúdo"
  >
    <SegmentedTabButton
      label="video"
      :active="props.modelValue === 'video'"
      @select="selectMode('video')"
    />
    <SegmentedTabButton
      label="texto"
      :active="props.modelValue === 'text'"
      @select="selectMode('text')"
    />
  </div>
</template>

<style scoped>
.c-content-switch {
  --switch-bg: var(--surface-muted);
  --switch-radius: var(--radius-control);
  --switch-padding: var(--space-tight);
  --switch-gap: var(--space-compact);

  display: inline-flex;
  align-items: center;
  gap: var(--switch-gap);
  padding: var(--switch-padding);
  border-radius: var(--switch-radius);
  background-color: var(--switch-bg);
  transition:
    background-color var(--duration-ui) var(--ease-out-quart),
    box-shadow var(--duration-ui) var(--ease-out-quart);
}

.c-content-switch.has-no-video :deep(.c-segmented-tab:first-child:not(.is-active)) {
  opacity: 0.6;
}
</style>
