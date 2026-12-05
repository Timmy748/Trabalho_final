<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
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

const trackRef = ref<HTMLElement | null>(null);
const measuredOffsets = ref<{ video: string; text: string } | null>(null);
let resizeObserver: ResizeObserver | null = null;

function measureClipPaths(): void {
  const trackEl = trackRef.value;
  if (!trackEl) {
    measuredOffsets.value = null;
    return;
  }

  const buttons = trackEl.querySelectorAll<HTMLButtonElement>('button.c-segmented-tab');
  const videoBtn = buttons[0];
  const textBtn = buttons[1];
  const trackRect = trackEl.getBoundingClientRect();

  if (!videoBtn || !textBtn || trackRect.width <= 0) {
    measuredOffsets.value = null;
    return;
  }

  const videoRect = videoBtn.getBoundingClientRect();
  const textRect = textBtn.getBoundingClientRect();
  if (videoRect.width <= 0 || textRect.width <= 0) {
    measuredOffsets.value = null;
    return;
  }

  const formatInset = (rect: DOMRect): string => {
    const leftPct = ((Math.max(0, rect.left - trackRect.left) / trackRect.width) * 100).toFixed(2);
    const rightPct = ((Math.max(0, trackRect.right - rect.right) / trackRect.width) * 100).toFixed(2);
    return `inset(0 ${rightPct}% 0 ${leftPct}% round 999px)`;
  };

  measuredOffsets.value = {
    video: formatInset(videoRect),
    text: formatInset(textRect),
  };
}

onMounted(() => {
  measureClipPaths();
  if (typeof ResizeObserver !== 'undefined' && trackRef.value) {
    resizeObserver = new ResizeObserver(() => {
      measureClipPaths();
    });
    resizeObserver.observe(trackRef.value);
  }
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
});

const overlayClipPath = computed(() => {
  if (measuredOffsets.value) {
    return props.modelValue === 'video' ? measuredOffsets.value.video : measuredOffsets.value.text;
  }
  return props.modelValue === 'video'
    ? 'inset(0 50% 0 0 round 999px)'
    : 'inset(0 0 0 50% round 999px)';
});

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
    <div ref="trackRef" class="c-content-switch__track">
      <div class="c-content-switch__base">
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

      <div
        class="c-content-switch__overlay"
        :style="{ clipPath: overlayClipPath }"
        aria-hidden="true"
      >
        <span class="c-content-switch__overlay-item">video</span>
        <span class="c-content-switch__overlay-item">texto</span>
      </div>
    </div>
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
  padding: var(--switch-padding);
  border-radius: var(--switch-radius);
  background-color: var(--switch-bg);
  transition:
    background-color var(--duration-ui) var(--ease-out-quart),
    box-shadow var(--duration-ui) var(--ease-out-quart);
}

.c-content-switch__track {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.c-content-switch__base {
  display: inline-flex;
  align-items: center;
  gap: var(--switch-gap);
}

.c-content-switch__base :deep(.c-segmented-tab) {
  color: var(--text-secondary);
  font-weight: 500;
}

.c-content-switch__base :deep(.c-segmented-tab.is-active) {
  --tab-bg: transparent;
  color: var(--text-primary);
  font-weight: 500;
}

.c-content-switch__overlay {
  position: absolute;
  inset: 0;
  display: inline-flex;
  align-items: center;
  gap: var(--switch-gap);
  border-radius: var(--radius-control);
  background: var(--surface-canvas);
  color: var(--text-primary);
  pointer-events: none;
  transition: clip-path var(--duration-ui) var(--ease-out-expo);
}

.c-content-switch__overlay-item {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-element) var(--space-control);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  font-weight: 500;
  line-height: var(--p-line-height-snug);
  white-space: nowrap;
}

.c-content-switch.has-no-video .c-content-switch__base :deep(.c-segmented-tab:first-child:not(.is-active)) {
  opacity: 0.6;
}
</style>
