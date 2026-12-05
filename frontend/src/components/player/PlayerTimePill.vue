<script setup lang="ts">
import { useVideoPlayer } from '@/composables/player';

const player = useVideoPlayer();
</script>

<template>
  <span class="c-player-time-pill">
    {{ player.formattedTime.value }}
  </span>
</template>

<style scoped>
.c-player-time-pill {
  --player-pill-bg: var(--surface-overlay);
  --player-pill-fg: var(--text-on-accent);
  --player-pill-radius: var(--radius-control);
  --player-pill-py: var(--space-element);
  --player-pill-px: var(--space-control);

  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: var(--player-pill-py) var(--player-pill-px);
  border-radius: var(--player-pill-radius);
  background-color: var(--player-pill-bg);
  color: var(--player-pill-fg);
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  white-space: nowrap;
  user-select: none;
}
</style>
