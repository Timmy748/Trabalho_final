<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import SegmentedTabButton from '@/components/atoms/SegmentedTabButton.vue';

export type ContentMode = 'video' | 'text';

export interface ContentSwitchOption<T extends string = string> {
  value: T;
  label: string;
}

export interface ContentSwitchProps {
  modelValue: string;
  hasVideo?: boolean | undefined;
  options?: readonly [ContentSwitchOption, ContentSwitchOption] | undefined;
  ariaLabel?: string | undefined;
}

const DEFAULT_OPTIONS: readonly [ContentSwitchOption, ContentSwitchOption] = [
  { value: 'video', label: 'video' },
  { value: 'text', label: 'texto' },
];

const props = withDefaults(defineProps<ContentSwitchProps>(), {
  hasVideo: true,
  options: undefined,
  ariaLabel: 'Modo de conteúdo',
});

const emit = defineEmits<{
  'update:modelValue': [value: ContentMode];
}>();

const resolvedOptions = computed(() => props.options ?? DEFAULT_OPTIONS);
const firstOption = computed(() => resolvedOptions.value[0]);
const secondOption = computed(() => resolvedOptions.value[1]);

const trackRef = ref<HTMLElement | null>(null);
const measuredOffsets = ref<{ first: string; second: string } | null>(null);
let resizeObserver: ResizeObserver | null = null;

function measureClipPaths(): void {
  const trackEl = trackRef.value;
  if (!trackEl) {
    measuredOffsets.value = null;
    return;
  }

  const buttons = trackEl.querySelectorAll<HTMLButtonElement>('button.c-segmented-tab');
  const firstBtn = buttons[0];
  const secondBtn = buttons[1];
  const trackRect = trackEl.getBoundingClientRect();

  if (!firstBtn || !secondBtn || trackRect.width <= 0) {
    measuredOffsets.value = null;
    return;
  }

  const firstRect = firstBtn.getBoundingClientRect();
  const secondRect = secondBtn.getBoundingClientRect();
  if (firstRect.width <= 0 || secondRect.width <= 0) {
    measuredOffsets.value = null;
    return;
  }

  const formatInset = (rect: DOMRect): string => {
    const leftPct = ((Math.max(0, rect.left - trackRect.left) / trackRect.width) * 100).toFixed(2);
    const rightPct = ((Math.max(0, trackRect.right - rect.right) / trackRect.width) * 100).toFixed(2);
    return `inset(0 ${rightPct}% 0 ${leftPct}% round 999px)`;
  };

  measuredOffsets.value = {
    first: formatInset(firstRect),
    second: formatInset(secondRect),
  };
}

watch(
  () => props.options,
  async () => {
    await nextTick();
    measureClipPaths();
  },
  { deep: true },
);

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

const isFirstActive = computed(() => props.modelValue === firstOption.value.value);

const overlayClipPath = computed(() => {
  if (measuredOffsets.value) {
    return isFirstActive.value ? measuredOffsets.value.first : measuredOffsets.value.second;
  }
  return isFirstActive.value
    ? 'inset(0 50% 0 0 round 999px)'
    : 'inset(0 0 0 50% round 999px)';
});

const switchClasses = computed(() => [
  'c-content-switch',
  isFirstActive.value ? 'is-video' : 'is-text',
  { 'has-no-video': !props.hasVideo },
]);

function selectMode(mode: string): void {
  if (mode !== props.modelValue) {
    emit('update:modelValue', mode as ContentMode);
  }
}
</script>

<template>
  <div
    :class="switchClasses"
    role="group"
    :aria-label="props.ariaLabel"
  >
    <div ref="trackRef" class="c-content-switch__track">
      <div class="c-content-switch__base">
        <SegmentedTabButton
          :label="firstOption.label"
          :active="props.modelValue === firstOption.value"
          @select="selectMode(firstOption.value)"
        />
        <SegmentedTabButton
          :label="secondOption.label"
          :active="props.modelValue === secondOption.value"
          @select="selectMode(secondOption.value)"
        />
      </div>

      <div
        class="c-content-switch__overlay"
        :style="{ clipPath: overlayClipPath }"
        aria-hidden="true"
      >
        <span class="c-content-switch__overlay-item">{{ firstOption.label }}</span>
        <span class="c-content-switch__overlay-item">{{ secondOption.label }}</span>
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
