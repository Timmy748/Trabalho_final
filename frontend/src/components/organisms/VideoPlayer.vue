<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  PlayerFullscreenButton,
  PlayerPlayPauseButton,
  PlayerQualityMenu,
  PlayerSeekbar,
  PlayerSkipButton,
  PlayerTimePill,
  PlayerVolumeControl,
} from '@/components/player';
import { provideVideoPlayer } from '@/composables/player';

export type VideoStatus = 'pending' | 'processing' | 'ready' | 'failed';

export interface VideoPlayerProps {
  src: string | null;
  poster?: string | null | undefined;
  initialSeekSeconds?: number | undefined;
  title?: string | undefined;
  videoStatus?: VideoStatus | null | undefined;
}

const props = withDefaults(defineProps<VideoPlayerProps>(), {
  poster: null,
  initialSeekSeconds: 0,
  title: undefined,
  videoStatus: null,
});

const emit = defineEmits<{
  progressUpdate: [seconds: number];
  ended: [];
  error: [message: string];
}>();

const player = provideVideoPlayer({
  onProgressHeartbeat: (seconds) => {
    emit('progressUpdate', seconds);
  },
});

const containerEl = ref<HTMLElement | null>(null);
const videoEl = ref<HTMLVideoElement | null>(null);

const normalizedSrc = computed(() => {
  if (typeof props.src !== 'string') {
    return null;
  }
  const trimmed = props.src.trim();
  return trimmed.length > 0 ? trimmed : null;
});

const isStatusBlocked = computed(
  () =>
    props.videoStatus === 'pending' ||
    props.videoStatus === 'processing' ||
    props.videoStatus === 'failed',
);

const canLoadSource = computed(
  () => normalizedSrc.value !== null && !isStatusBlocked.value,
);

const isLoadingOrBuffering = computed(
  () =>
    canLoadSource.value &&
    (player.status.value === 'loading' || player.status.value === 'buffering'),
);

const hasBlockingPlaceholder = computed(
  () =>
    isStatusBlocked.value ||
    normalizedSrc.value === null ||
    player.status.value === 'error',
);

const statusPlaceholder = computed(() => {
  if (props.videoStatus === 'processing') {
    return {
      title: 'Processando vídeo',
      description: 'Este vídeo está sendo preparado e ficará disponível em breve.',
      showSpinner: true,
    };
  }
  if (props.videoStatus === 'pending') {
    return {
      title: 'Vídeo na fila de processamento',
      description: 'Aguardando o início do processamento do vídeo.',
      showSpinner: true,
    };
  }
  if (props.videoStatus === 'failed') {
    return {
      title: 'Falha no processamento',
      description: 'Não foi possível processar este vídeo.',
      showSpinner: false,
    };
  }
  if (player.status.value === 'error') {
    return {
      title: 'Erro ao reproduzir vídeo',
      description: player.errorMessage.value ?? 'Não foi possível carregar o vídeo.',
      showSpinner: false,
    };
  }
  if (normalizedSrc.value === null) {
    return {
      title: 'Vídeo indisponível',
      description: 'Nenhuma fonte de vídeo foi informada.',
      showSpinner: false,
    };
  }
  return null;
});

const areControlsVisible = computed(
  () =>
    !hasBlockingPlaceholder.value &&
    (player.controlsVisible.value ||
      player.status.value === 'paused' ||
      player.status.value === 'ended'),
);

const containerAriaLabel = computed(() =>
  props.title ? `Reprodutor de vídeo: ${props.title}` : 'Reprodutor de vídeo',
);

let loadedSourceKey: string | null = null;

function syncSource(): void {
  if (!canLoadSource.value || normalizedSrc.value === null) {
    loadedSourceKey = null;
    if (player.status.value === 'playing' || player.status.value === 'buffering') {
      player.pause();
    }
    return;
  }
  const safeInitialSeek =
    Number.isFinite(props.initialSeekSeconds) && props.initialSeekSeconds > 0
      ? props.initialSeekSeconds
      : 0;
  const nextKey = `${normalizedSrc.value}::${safeInitialSeek}`;
  if (nextKey === loadedSourceKey) {
    return;
  }
  loadedSourceKey = nextKey;
  player.loadSource(normalizedSrc.value, safeInitialSeek);
}

onMounted(() => {
  player.attachContainerElement(containerEl.value);
  player.attachVideoElement(videoEl.value);
});

onBeforeUnmount(() => {
  player.attachContainerElement(null);
  player.attachVideoElement(null);
});

watch(
  () => [normalizedSrc.value, props.initialSeekSeconds, props.videoStatus] as const,
  () => {
    syncSource();
  },
  { immediate: true },
);

watch(
  () => player.status.value,
  (nextStatus, prevStatus) => {
    if (nextStatus === 'ended' && prevStatus !== 'ended') {
      emit('ended');
    }
    if (nextStatus === 'error' && prevStatus !== 'error') {
      emit('error', player.errorMessage.value ?? 'Não foi possível reproduzir o vídeo.');
    }
  },
);
</script>

<template>
  <div
    ref="containerEl"
    tabindex="0"
    role="region"
    :aria-label="containerAriaLabel"
    class="c-video-player"
    :class="{
      'is-playing': player.status.value === 'playing',
      'is-paused': player.status.value === 'paused' || player.status.value === 'ended',
      'is-loading': player.status.value === 'loading',
      'is-buffering': player.status.value === 'buffering',
      'is-error': player.status.value === 'error' || props.videoStatus === 'failed',
      'is-fullscreen': player.isFullscreen.value,
      'has-controls-visible': areControlsVisible,
      'is-unavailable': hasBlockingPlaceholder,
    }"
    @keydown="player.handleKeyboardShortcut"
    @pointermove="player.notifyPointerActivity"
    @pointerenter="player.notifyPointerActivity"
    @click="player.notifyPointerActivity"
  >
    <video
      ref="videoEl"
      class="c-video-player__video"
      :poster="props.poster ?? undefined"
      :aria-label="props.title || 'Vídeo'"
      playsinline
      preload="metadata"
    />

    <div
      v-if="isLoadingOrBuffering"
      class="c-video-player__buffering"
      role="status"
      aria-live="polite"
      aria-label="Carregando vídeo"
    >
      <span class="c-video-player__spinner" aria-hidden="true" />
    </div>

    <div
      v-if="statusPlaceholder"
      class="c-video-player__status-overlay"
      role="status"
      aria-live="polite"
    >
      <span
        v-if="statusPlaceholder.showSpinner"
        class="c-video-player__spinner"
        aria-hidden="true"
      />
      <p class="c-video-player__status-title">
        {{ statusPlaceholder.title }}
      </p>
      <p class="c-video-player__status-description">
        {{ statusPlaceholder.description }}
      </p>
    </div>

    <div
      class="c-video-player__center-overlay"
      :aria-hidden="!areControlsVisible || isLoadingOrBuffering ? 'true' : undefined"
    >
      <div class="c-video-player__center-cluster">
        <PlayerSkipButton direction="backward" />
        <PlayerPlayPauseButton variant="overlay" />
        <PlayerSkipButton direction="forward" />
      </div>
    </div>

    <div
      class="c-video-player__bottom-bar"
      :aria-hidden="!areControlsVisible ? 'true' : undefined"
    >
      <div class="c-video-player__seek-row">
        <PlayerSeekbar />
      </div>
      <div class="c-video-player__controls-row">
        <div class="c-video-player__controls-left">
          <PlayerPlayPauseButton variant="bar" />
          <PlayerVolumeControl />
          <PlayerTimePill />
        </div>
        <div class="c-video-player__controls-right">
          <PlayerQualityMenu />
          <PlayerFullscreenButton />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.c-video-player {
  --player-bg: var(--p-color-black);
  --player-fg: var(--text-on-accent);
  --player-overlay-bg: var(--surface-overlay);
  --player-gradient: linear-gradient(180deg, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0.85) 100%);
  --player-bar-padding: var(--space-control);
  --player-control-gap: var(--space-compact);

  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: var(--radius-card);
  overflow: hidden;
  background: var(--player-bg);
  color: var(--player-fg);
  font-family: var(--font-sans);
  user-select: none;
  outline: none;
}

.c-video-player:focus-visible {
  outline: var(--border-width-track) solid var(--accent-primary);
  outline-offset: var(--p-border-2);
}

.c-video-player.is-fullscreen {
  width: 100%;
  height: 100%;
  border-radius: 0;
}

.c-video-player__video {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: var(--player-bg);
}

.c-video-player__buffering {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.c-video-player__status-overlay {
  position: absolute;
  inset: 0;
  z-index: 4;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-element);
  padding: var(--space-card);
  background: var(--player-overlay-bg);
  text-align: center;
}

.c-video-player__status-title {
  margin: 0;
  font-size: var(--text-size-lead);
  font-weight: 600;
  line-height: 1.25;
  color: var(--player-fg);
}

.c-video-player__status-description {
  margin: 0;
  max-width: 42ch;
  font-size: var(--text-size-body);
  line-height: 1.4;
  color: rgba(255, 255, 255, 0.78);
}

.c-video-player__spinner {
  width: 40px;
  height: 40px;
  border: 3px solid rgba(255, 255, 255, 0.24);
  border-top-color: var(--player-fg);
  border-radius: var(--radius-control);
  animation: c-video-player-spin 0.8s linear infinite;
}

.c-video-player__center-overlay {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  opacity: 0;
  transform: scale(0.96);
  transition:
    opacity var(--duration-ui) var(--ease-out-expo),
    transform var(--duration-ui) var(--ease-out-expo);
}

.c-video-player__center-cluster {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-card);
  pointer-events: none;
}

.c-video-player.has-controls-visible:not(.is-unavailable):not(.is-loading):not(.is-buffering)
  .c-video-player__center-overlay {
  opacity: 1;
  transform: scale(1);
}

.c-video-player.has-controls-visible:not(.is-unavailable):not(.is-loading):not(.is-buffering)
  .c-video-player__center-cluster {
  pointer-events: auto;
}

.c-video-player__bottom-bar {
  position: absolute;
  inset-inline: 0;
  bottom: 0;
  z-index: 3;
  display: flex;
  flex-direction: column;
  gap: var(--space-compact);
  padding: var(--space-feature) var(--player-bar-padding) var(--player-bar-padding);
  background: var(--player-gradient);
  pointer-events: none;
  opacity: 0;
  transform: translateY(6px);
  transition:
    opacity var(--duration-ui) var(--ease-out-expo),
    transform var(--duration-ui) var(--ease-out-expo);
}

.c-video-player.has-controls-visible:not(.is-unavailable) .c-video-player__bottom-bar {
  opacity: 1;
  transform: translateY(0);
  pointer-events: auto;
}

.c-video-player__seek-row {
  width: 100%;
}

.c-video-player__controls-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-control);
}

.c-video-player__controls-left,
.c-video-player__controls-right {
  display: flex;
  align-items: center;
  gap: var(--player-control-gap);
}

@keyframes c-video-player-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
