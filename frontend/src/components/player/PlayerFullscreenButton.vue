<script setup lang="ts">
import { computed } from 'vue';
import { Maximize, Minimize } from 'kubai-icons-vue/line';
import { useVideoPlayer } from '@/composables/player';

const player = useVideoPlayer();

const isFullscreen = computed(() => player.isFullscreen.value);
const ariaLabel = computed(() =>
  isFullscreen.value ? 'Sair da tela cheia' : 'Entrar em tela cheia',
);

function handleClick(): void {
  void player.toggleFullscreen();
}
</script>

<template>
  <button
    type="button"
    class="c-player-fullscreen-btn"
    :class="{ 'is-fullscreen': isFullscreen }"
    :aria-label="ariaLabel"
    :aria-pressed="isFullscreen"
    data-kubai-trigger
    @click="handleClick"
  >
    <Transition name="c-player-fullscreen-swap" mode="out-in">
      <Minimize
        v-if="isFullscreen"
        key="minimize"
        class="c-player-fullscreen-btn__icon"
        :size="20"
        color="currentColor"
        variant="fill"
        trigger="parent"
        aria-hidden="true"
      />
      <Maximize
        v-else
        key="maximize"
        class="c-player-fullscreen-btn__icon"
        :size="20"
        color="currentColor"
        variant="fill"
        trigger="parent"
        aria-hidden="true"
      />
    </Transition>
  </button>
</template>

<style scoped>
.c-player-fullscreen-btn {
  --player-control-size: 44px;
  --player-control-fg: var(--text-on-accent);
  --player-control-hover-bg: rgba(255, 255, 255, 0.14);

  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: var(--player-control-size);
  min-height: var(--player-control-size);
  padding: 0;
  border: 0;
  border-radius: var(--radius-control);
  background-color: transparent;
  color: var(--player-control-fg);
  cursor: pointer;
  user-select: none;
  transition:
    transform var(--duration-micro) var(--ease-out-expo),
    background-color var(--duration-micro) var(--ease-hover);
}

.c-player-fullscreen-btn:hover {
  background-color: var(--player-control-hover-bg);
}

.c-player-fullscreen-btn:active {
  transform: scale(0.94);
}

.c-player-fullscreen-btn:focus-visible {
  outline: var(--border-width-track) solid var(--text-on-accent);
  outline-offset: var(--p-border-2);
}

.c-player-fullscreen-btn__icon {
  display: block;
  flex-shrink: 0;
}

.c-player-fullscreen-swap-enter-active,
.c-player-fullscreen-swap-leave-active {
  transition:
    opacity 110ms var(--ease-out-expo),
    transform 110ms var(--ease-out-expo);
}

.c-player-fullscreen-swap-enter-from,
.c-player-fullscreen-swap-leave-to {
  opacity: 0;
  transform: scale(0.82);
}
</style>
