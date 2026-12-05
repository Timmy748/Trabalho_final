<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { useVideoPlayer } from '@/composables/player';
import { formatSecondsToClock } from '@/utils/formatters';

const KEYBOARD_SEEK_STEP_SECONDS = 5;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

const player = useVideoPlayer();

const trackRootEl = ref<HTMLElement | null>(null);
const isScrubbing = ref(false);
const isHovering = ref(false);
const scrubRatio = ref(0);
const hoverRatio = ref(0);

let lastPointerDownClientX: number | null = null;

const duration = computed(() =>
  Number.isFinite(player.duration.value) && player.duration.value > 0 ? player.duration.value : 0,
);

const activeTime = computed(() =>
  isScrubbing.value ? scrubRatio.value * duration.value : player.currentTime.value,
);

const progressPercent = computed(() => {
  if (duration.value <= 0) {
    return 0;
  }
  return clamp((activeTime.value / duration.value) * 100, 0, 100);
});

const bufferedPercent = computed(() => {
  if (duration.value <= 0) {
    return 0;
  }
  return clamp((player.bufferedEnd.value / duration.value) * 100, 0, 100);
});

const hoverPercent = computed(() =>
  clamp((isScrubbing.value ? scrubRatio.value : hoverRatio.value) * 100, 0, 100),
);

const hoverTime = computed(() => (hoverPercent.value / 100) * duration.value);
const formattedHoverTime = computed(() => formatSecondsToClock(hoverTime.value));
const formattedCurrentTime = computed(() => formatSecondsToClock(activeTime.value));

function computeRatioFromClientX(clientX: number): number {
  const el = trackRootEl.value;
  if (!el) {
    return 0;
  }
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0) {
    return 0;
  }
  return clamp((clientX - rect.left) / rect.width, 0, 1);
}

function seekToRatio(ratio: number): void {
  scrubRatio.value = ratio;
  hoverRatio.value = ratio;
  player.seekTo(ratio * duration.value);
}

function handleWindowPointerMove(event: PointerEvent): void {
  if (!isScrubbing.value) {
    return;
  }
  const ratio = computeRatioFromClientX(event.clientX);
  seekToRatio(ratio);
}

function stopScrubbing(): void {
  if (!isScrubbing.value) {
    return;
  }
  isScrubbing.value = false;
  detachWindowListeners();
}

function handleWindowPointerUp(event: PointerEvent): void {
  if (!isScrubbing.value) {
    return;
  }
  const ratio = computeRatioFromClientX(event.clientX);
  seekToRatio(ratio);
  stopScrubbing();
}

function attachWindowListeners(): void {
  if (typeof window === 'undefined') {
    return;
  }
  window.addEventListener('pointermove', handleWindowPointerMove);
  window.addEventListener('pointerup', handleWindowPointerUp);
  window.addEventListener('pointercancel', stopScrubbing);
}

function detachWindowListeners(): void {
  if (typeof window === 'undefined') {
    return;
  }
  window.removeEventListener('pointermove', handleWindowPointerMove);
  window.removeEventListener('pointerup', handleWindowPointerUp);
  window.removeEventListener('pointercancel', stopScrubbing);
}

function handlePointerEnter(event: PointerEvent): void {
  isHovering.value = true;
  if (!isScrubbing.value) {
    hoverRatio.value = computeRatioFromClientX(event.clientX);
  }
}

function handlePointerLeave(): void {
  isHovering.value = false;
}

function safeCapturePointer(el: HTMLElement | null, pointerId: number): void {
  if (!el || typeof el.setPointerCapture !== 'function') {
    return;
  }
  try {
    el.setPointerCapture(pointerId);
  } catch {
    return;
  }
}

function handlePointerDown(event: PointerEvent): void {
  if (event.pointerType === 'mouse' && event.button !== 0) {
    return;
  }
  lastPointerDownClientX = event.clientX;
  isScrubbing.value = true;
  const ratio = computeRatioFromClientX(event.clientX);
  seekToRatio(ratio);
  safeCapturePointer(trackRootEl.value, event.pointerId);
  attachWindowListeners();
}

function handleElementPointerMove(event: PointerEvent): void {
  const ratio = computeRatioFromClientX(event.clientX);
  if (isScrubbing.value) {
    seekToRatio(ratio);
    return;
  }
  hoverRatio.value = ratio;
}

function handleElementPointerUp(event: PointerEvent): void {
  if (!isScrubbing.value) {
    return;
  }
  const ratio = computeRatioFromClientX(event.clientX);
  seekToRatio(ratio);
  stopScrubbing();
}

function handleClick(event: MouseEvent): void {
  if (lastPointerDownClientX !== null && lastPointerDownClientX === event.clientX) {
    lastPointerDownClientX = null;
    return;
  }
  lastPointerDownClientX = null;
  const ratio = computeRatioFromClientX(event.clientX);
  seekToRatio(ratio);
}

function handleKeyDown(event: KeyboardEvent): void {
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    player.seekTo(player.currentTime.value - KEYBOARD_SEEK_STEP_SECONDS);
    return;
  }
  if (event.key === 'ArrowRight') {
    event.preventDefault();
    player.seekTo(player.currentTime.value + KEYBOARD_SEEK_STEP_SECONDS);
    return;
  }
  if (event.key === 'Home') {
    event.preventDefault();
    player.seekTo(0);
    return;
  }
  if (event.key === 'End') {
    event.preventDefault();
    player.seekTo(duration.value);
  }
}

onBeforeUnmount(() => {
  detachWindowListeners();
});
</script>

<template>
  <div
    ref="trackRootEl"
    role="slider"
    tabindex="0"
    class="c-player-seekbar"
    :class="{
      'is-scrubbing': isScrubbing,
      'has-hover': isHovering,
    }"
    aria-label="Progresso do vídeo"
    :aria-valuemin="0"
    :aria-valuemax="Math.round(duration)"
    :aria-valuenow="Math.round(activeTime)"
    :aria-valuetext="formattedCurrentTime"
    @pointerenter="handlePointerEnter"
    @pointerleave="handlePointerLeave"
    @pointerdown="handlePointerDown"
    @pointermove="handleElementPointerMove"
    @pointerup="handleElementPointerUp"
    @pointercancel="stopScrubbing"
    @click="handleClick"
    @keydown="handleKeyDown"
  >
    <div
      v-if="isHovering || isScrubbing"
      class="c-player-seekbar__tooltip"
      :style="{ left: `${hoverPercent}%` }"
      aria-hidden="true"
    >
      {{ formattedHoverTime }}
    </div>
    <div class="c-player-seekbar__track" aria-hidden="true">
      <div
        class="c-player-seekbar__buffered"
        :style="{ width: `${bufferedPercent}%` }"
      />
      <div
        class="c-player-seekbar__fill"
        :style="{ width: `${progressPercent}%` }"
      />
      <div
        class="c-player-seekbar__thumb"
        :style="{ left: `${progressPercent}%` }"
      />
    </div>
  </div>
</template>

<style scoped>
.c-player-seekbar {
  --player-seekbar-hit-height: 24px;
  --player-seekbar-track-height: 4px;
  --player-seekbar-track-hover-height: 6px;
  --player-seekbar-track-bg: rgba(255, 255, 255, 0.24);
  --player-seekbar-buffered-bg: rgba(255, 255, 255, 0.42);
  --player-seekbar-fill-bg: var(--p-color-gray-100);
  --player-seekbar-thumb-size: 12px;

  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
  height: var(--player-seekbar-hit-height);
  cursor: pointer;
  touch-action: none;
  user-select: none;
}

.c-player-seekbar:focus-visible {
  outline: var(--border-width-track) solid var(--text-on-accent);
  outline-offset: var(--p-border-2);
  border-radius: var(--radius-badge);
}

.c-player-seekbar__tooltip {
  position: absolute;
  bottom: calc(100% + var(--space-tight));
  transform: translateX(-50%);
  transform-origin: bottom center;
  padding: var(--space-tight) var(--space-compact);
  border-radius: var(--radius-chip);
  background-color: var(--surface-overlay);
  color: var(--text-on-accent);
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  white-space: nowrap;
  pointer-events: none;
}

.c-player-seekbar__track {
  position: relative;
  width: 100%;
  height: var(--player-seekbar-track-height);
  border-radius: var(--radius-control);
  background-color: var(--player-seekbar-track-bg);
  transition: height var(--duration-micro) var(--ease-out-expo);
}

.c-player-seekbar:hover .c-player-seekbar__track,
.c-player-seekbar.has-hover .c-player-seekbar__track,
.c-player-seekbar.is-scrubbing .c-player-seekbar__track,
.c-player-seekbar:focus-visible .c-player-seekbar__track {
  height: var(--player-seekbar-track-hover-height);
}

.c-player-seekbar__buffered,
.c-player-seekbar__fill {
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
  border-radius: var(--radius-control);
  pointer-events: none;
}

.c-player-seekbar__buffered {
  background-color: var(--player-seekbar-buffered-bg);
  transition: width var(--duration-micro) var(--ease-out-quart);
}

.c-player-seekbar__fill {
  background-color: var(--player-seekbar-fill-bg);
}

.c-player-seekbar__thumb {
  position: absolute;
  top: 50%;
  width: var(--player-seekbar-thumb-size);
  height: var(--player-seekbar-thumb-size);
  border-radius: var(--radius-control);
  background-color: var(--player-seekbar-fill-bg);
  transform: translate(-50%, -50%) scale(0);
  pointer-events: none;
  transition: transform var(--duration-micro) var(--ease-out-expo);
}

.c-player-seekbar:hover .c-player-seekbar__thumb,
.c-player-seekbar.has-hover .c-player-seekbar__thumb,
.c-player-seekbar.is-scrubbing .c-player-seekbar__thumb,
.c-player-seekbar:focus-visible .c-player-seekbar__thumb {
  transform: translate(-50%, -50%) scale(1);
}
</style>
