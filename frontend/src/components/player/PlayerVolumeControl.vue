<script setup lang="ts">
import { computed, ref } from 'vue';
import { Volume, VolumeX } from 'kubai-icons-vue/line';
import { useVideoPlayer } from '@/composables/player';

const player = useVideoPlayer();

const rootEl = ref<HTMLElement | null>(null);
const isHovered = ref(false);
const isFocusedWithin = ref(false);

const isMuted = computed(() => player.muted.value || player.volume.value <= 0);
const isSliderOpen = computed(() => isHovered.value || isFocusedWithin.value);
const effectiveVolume = computed(() => (player.muted.value ? 0 : player.volume.value));
const iconComponent = computed(() => (isMuted.value ? VolumeX : Volume));
const muteAriaLabel = computed(() => (isMuted.value ? 'Ativar som' : 'Silenciar'));

function handlePointerEnter(): void {
  isHovered.value = true;
}

function handlePointerLeave(): void {
  isHovered.value = false;
}

function handleFocusIn(): void {
  isFocusedWithin.value = true;
}

function handleFocusOut(event: FocusEvent): void {
  const nextTarget = event.relatedTarget;
  if (nextTarget instanceof Node && rootEl.value?.contains(nextTarget)) {
    return;
  }
  isFocusedWithin.value = false;
}

function handleToggleMute(): void {
  player.toggleMute();
}

function handleVolumeInput(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) {
    return;
  }
  const parsed = Number(target.value);
  if (Number.isFinite(parsed)) {
    player.setVolume(parsed);
  }
}
</script>

<template>
  <div
    ref="rootEl"
    class="c-player-volume"
    :class="{
      'is-muted': isMuted,
      'has-slider-open': isSliderOpen,
    }"
    @pointerenter="handlePointerEnter"
    @pointerleave="handlePointerLeave"
    @focusin="handleFocusIn"
    @focusout="handleFocusOut"
  >
    <button
      type="button"
      class="c-player-volume__mute-btn"
      :aria-label="muteAriaLabel"
      :aria-pressed="isMuted"
      data-kubai-trigger
      @click="handleToggleMute"
    >
      <component
        :is="iconComponent"
        class="c-player-volume__icon"
        :size="20"
        color="currentColor"
        variant="fill"
        trigger="parent"
        aria-hidden="true"
      />
    </button>
    <div class="c-player-volume__slider-wrap">
      <input
        type="range"
        class="c-player-volume__slider"
        min="0"
        max="1"
        step="0.01"
        :value="effectiveVolume"
        aria-label="Volume"
        @input="handleVolumeInput"
        @change="handleVolumeInput"
      />
    </div>
  </div>
</template>

<style scoped>
.c-player-volume {
  --player-control-size: 44px;
  --player-control-fg: var(--text-on-accent);
  --player-control-hover-bg: rgba(255, 255, 255, 0.14);
  --player-volume-slider-width: 84px;

  display: inline-flex;
  align-items: center;
  color: var(--player-control-fg);
}

.c-player-volume__mute-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: var(--player-control-size);
  min-height: var(--player-control-size);
  padding: 0;
  border: 0;
  border-radius: var(--radius-control);
  background-color: transparent;
  color: inherit;
  cursor: pointer;
  user-select: none;
  transition:
    transform var(--duration-micro) var(--ease-out-expo),
    background-color var(--duration-micro) var(--ease-hover),
    opacity var(--duration-micro) var(--ease-out-expo);
}

.c-player-volume__mute-btn:hover {
  background-color: var(--player-control-hover-bg);
}

.c-player-volume__mute-btn:active {
  transform: scale(0.94);
}

.c-player-volume__mute-btn:focus-visible {
  outline: var(--border-width-track) solid var(--text-on-accent);
  outline-offset: var(--p-border-2);
}

.c-player-volume.is-muted .c-player-volume__mute-btn {
  opacity: 0.78;
}

.c-player-volume__icon {
  display: block;
  flex-shrink: 0;
}

.c-player-volume__slider-wrap {
  display: inline-flex;
  align-items: center;
  width: 0;
  opacity: 0;
  overflow: hidden;
  transform-origin: left center;
  transition:
    width var(--duration-ui) var(--ease-out-expo),
    opacity var(--duration-micro) var(--ease-out-expo),
    padding-right var(--duration-ui) var(--ease-out-expo);
}

.c-player-volume.has-slider-open .c-player-volume__slider-wrap {
  width: var(--player-volume-slider-width);
  padding-right: var(--space-compact);
  opacity: 1;
}

.c-player-volume__slider {
  width: 100%;
  height: 4px;
  margin: 0;
  accent-color: var(--p-color-gray-100);
  cursor: pointer;
}

.c-player-volume__slider:focus-visible {
  outline: var(--border-width-track) solid var(--text-on-accent);
  outline-offset: var(--p-border-2);
}
</style>
