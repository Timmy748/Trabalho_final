<script setup lang="ts">
import { computed } from 'vue';
import { ChevronLeft, ChevronRight } from 'kubai-icons-vue/line';
import { useVideoPlayer } from '@/composables/player';

export type SkipDirection = 'backward' | 'forward';

export interface PlayerSkipButtonProps {
  direction: SkipDirection;
  seconds?: number | undefined;
}

const props = withDefaults(defineProps<PlayerSkipButtonProps>(), {
  seconds: 10,
});

const player = useVideoPlayer();

const safeSeconds = computed(() =>
  Number.isFinite(props.seconds) && props.seconds > 0 ? Math.round(props.seconds) : 10,
);
const isBackward = computed(() => props.direction === 'backward');
const iconComponent = computed(() => (isBackward.value ? ChevronLeft : ChevronRight));
const ariaLabel = computed(() =>
  isBackward.value
    ? `Retroceder ${safeSeconds.value} segundos`
    : `Avançar ${safeSeconds.value} segundos`,
);

function handleClick(): void {
  const delta = isBackward.value ? -safeSeconds.value : safeSeconds.value;
  player.skipBy(delta);
}
</script>

<template>
  <button
    type="button"
    class="c-player-skip-btn"
    :class="{
      'is-backward': isBackward,
      'is-forward': !isBackward,
    }"
    :aria-label="ariaLabel"
    data-kubai-trigger
    @click="handleClick"
  >
    <component
      :is="iconComponent"
      class="c-player-skip-btn__icon"
      :size="20"
      color="currentColor"
      variant="fill"
      trigger="parent"
      aria-hidden="true"
    />
    <span class="c-player-skip-btn__seconds">{{ safeSeconds }}s</span>
  </button>
</template>

<style scoped>
.c-player-skip-btn {
  --player-control-size: 44px;
  --player-control-fg: var(--text-on-accent);
  --player-control-bg: transparent;
  --player-control-hover-bg: rgba(255, 255, 255, 0.14);
  --player-control-radius: var(--radius-control);

  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: var(--player-control-size);
  min-height: var(--player-control-size);
  padding: 0 var(--space-compact);
  border: 0;
  border-radius: var(--player-control-radius);
  background-color: var(--player-control-bg);
  color: var(--player-control-fg);
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  cursor: pointer;
  user-select: none;
  transition:
    transform var(--duration-micro) var(--ease-out-expo),
    background-color var(--duration-micro) var(--ease-hover);
}

.c-player-skip-btn:hover {
  background-color: var(--player-control-hover-bg);
}

.c-player-skip-btn.is-backward:active {
  transform: scale(0.94) translateX(-2px);
}

.c-player-skip-btn.is-forward:active {
  transform: scale(0.94) translateX(2px);
}

.c-player-skip-btn:focus-visible {
  outline: var(--border-width-track) solid var(--text-on-accent);
  outline-offset: var(--p-border-2);
}

.c-player-skip-btn__icon {
  display: block;
  flex-shrink: 0;
}

.c-player-skip-btn__seconds {
  line-height: 1;
}
</style>
