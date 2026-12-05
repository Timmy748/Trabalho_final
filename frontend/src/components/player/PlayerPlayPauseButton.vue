<script setup lang="ts">
import { computed } from 'vue';
import { Pause, Play } from 'kubai-icons-vue/line';
import { useVideoPlayer } from '@/composables/player';

export type PlayPauseVariant = 'bar' | 'overlay';

export interface PlayerPlayPauseButtonProps {
  variant?: PlayPauseVariant | undefined;
  overlay?: boolean | undefined;
}

const props = withDefaults(defineProps<PlayerPlayPauseButtonProps>(), {
  variant: 'bar',
  overlay: false,
});

const player = useVideoPlayer();

const isOverlay = computed(() => props.overlay || props.variant === 'overlay');
const isPlaying = computed(() => player.status.value === 'playing');
const isLoading = computed(
  () => player.status.value === 'loading' || player.status.value === 'buffering',
);
const isPaused = computed(() => !isPlaying.value && !isLoading.value);
const iconSize = computed(() => (isOverlay.value ? 32 : 20));
const ariaLabel = computed(() => (isPlaying.value ? 'Pausar vídeo' : 'Reproduzir vídeo'));

function handleClick(): void {
  void player.togglePlay();
}
</script>

<template>
  <button
    type="button"
    class="c-player-play-btn"
    :class="{
      'is-playing': isPlaying,
      'is-paused': isPaused,
      'is-loading': isLoading,
      'is-overlay': isOverlay,
    }"
    :aria-label="ariaLabel"
    :aria-pressed="isPlaying"
    :aria-busy="isLoading ? 'true' : undefined"
    data-kubai-trigger
    @click="handleClick"
  >
    <span class="c-player-play-btn__icon-wrap" aria-hidden="true">
      <Transition name="c-player-icon-swap" mode="out-in">
        <Pause
          v-if="isPlaying"
          key="pause"
          class="c-player-play-btn__icon"
          :size="iconSize"
          color="currentColor"
          variant="fill"
          trigger="parent"
        />
        <Play
          v-else
          key="play"
          class="c-player-play-btn__icon"
          :size="iconSize"
          color="currentColor"
          variant="fill"
          trigger="parent"
        />
      </Transition>
    </span>
  </button>
</template>

<style scoped>
.c-player-play-btn {
  --player-control-size: 44px;
  --player-control-fg: var(--text-on-accent);
  --player-control-bg: transparent;
  --player-control-hover-bg: rgba(255, 255, 255, 0.14);
  --player-control-radius: var(--radius-control);

  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: var(--player-control-size);
  min-height: var(--player-control-size);
  padding: 0;
  border: 0;
  border-radius: var(--player-control-radius);
  background-color: var(--player-control-bg);
  color: var(--player-control-fg);
  cursor: pointer;
  user-select: none;
  transition:
    transform var(--duration-micro) var(--ease-out-expo),
    background-color var(--duration-micro) var(--ease-hover),
    opacity var(--duration-micro) var(--ease-out-expo);
}

.c-player-play-btn:hover {
  background-color: var(--player-control-hover-bg);
}

.c-player-play-btn:active {
  transform: scale(0.94);
}

.c-player-play-btn:focus-visible {
  outline: var(--border-width-track) solid var(--text-on-accent);
  outline-offset: var(--p-border-2);
}

.c-player-play-btn.is-overlay {
  --player-control-size: 68px;
  --player-control-bg: var(--surface-overlay);
  --player-control-hover-bg: var(--p-color-black);
}

.c-player-play-btn.is-loading {
  opacity: 0.72;
}

.c-player-play-btn__icon-wrap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.c-player-play-btn__icon {
  display: block;
  flex-shrink: 0;
}

.c-player-icon-swap-enter-active,
.c-player-icon-swap-leave-active {
  transition:
    opacity 110ms var(--ease-out-expo),
    transform 110ms var(--ease-out-expo);
}

.c-player-icon-swap-enter-from,
.c-player-icon-swap-leave-to {
  opacity: 0;
  transform: scale(0.78);
}
</style>
