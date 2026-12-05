import Hls, { type ErrorData, type LevelSwitchedData, type ManifestParsedData } from 'hls.js';
import {
  computed,
  inject,
  onBeforeUnmount,
  provide,
  readonly,
  ref,
  type ComputedRef,
  type DeepReadonly,
  type InjectionKey,
  type Ref,
} from 'vue';
import { createVideoPlayerMachine, type VideoPlayerState } from '@/machines/video-player-machine';
import { formatSecondsToClock } from '@/utils/formatters';

export interface VideoQualityLevel {
  readonly index: number;
  readonly height: number;
  readonly label: string;
}

export interface VideoPlayerStateSnapshot {
  readonly status: VideoPlayerState;
  readonly currentTime: number;
  readonly duration: number;
  readonly bufferedEnd: number;
  readonly volume: number;
  readonly muted: boolean;
  readonly isFullscreen: boolean;
  readonly controlsVisible: boolean;
  readonly qualities: readonly VideoQualityLevel[];
  readonly activeQualityIndex: number;
  readonly errorMessage: string | null;
  readonly formattedTime: string;
}

export interface VideoPlayerMediatorOptions {
  readonly initialVolume?: number | undefined;
  readonly initialMuted?: boolean | undefined;
  readonly controlsHideDelayMs?: number | undefined;
  readonly progressHeartbeatIntervalMs?: number | undefined;
  readonly onProgressHeartbeat?: ((seconds: number) => void | Promise<void>) | undefined;
}

export interface VideoPlayerMediator {
  readonly status: DeepReadonly<Ref<VideoPlayerState>>;
  readonly currentTime: DeepReadonly<Ref<number>>;
  readonly duration: DeepReadonly<Ref<number>>;
  readonly bufferedEnd: DeepReadonly<Ref<number>>;
  readonly volume: DeepReadonly<Ref<number>>;
  readonly muted: DeepReadonly<Ref<boolean>>;
  readonly isFullscreen: DeepReadonly<Ref<boolean>>;
  readonly controlsVisible: DeepReadonly<Ref<boolean>>;
  readonly qualities: DeepReadonly<Ref<readonly VideoQualityLevel[]>>;
  readonly activeQualityIndex: DeepReadonly<Ref<number>>;
  readonly errorMessage: DeepReadonly<Ref<string | null>>;
  readonly formattedTime: ComputedRef<string>;
  readonly attachVideoElement: (videoEl: HTMLVideoElement | null) => void;
  readonly attachContainerElement: (containerEl: HTMLElement | null) => void;
  readonly loadSource: (url: string, initialSeekSeconds?: number) => void;
  readonly togglePlay: () => Promise<void>;
  readonly play: () => Promise<void>;
  readonly pause: () => void;
  readonly seekTo: (seconds: number) => void;
  readonly skipBy: (deltaSeconds: number) => void;
  readonly setVolume: (volume: number) => void;
  readonly toggleMute: () => void;
  readonly setQuality: (index: number) => void;
  readonly toggleFullscreen: () => Promise<void>;
  readonly notifyPointerActivity: () => void;
  readonly handleKeyboardShortcut: (event: KeyboardEvent) => void;
  readonly getSnapshot: () => VideoPlayerStateSnapshot;
  readonly destroy: () => void;
}

export const VIDEO_PLAYER_KEY: InjectionKey<VideoPlayerMediator> = Symbol('video-player-mediator');

const DEFAULT_CONTROLS_HIDE_DELAY_MS = 3000;
const DEFAULT_PROGRESS_HEARTBEAT_INTERVAL_MS = 5000;
const DEFAULT_SEEK_SKIP_SECONDS = 10;
const AUTO_QUALITY_LEVEL: VideoQualityLevel = { index: -1, height: 0, label: 'Auto' };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return false;
  }
  const tagName = target.tagName;
  if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
    return true;
  }
  return target.isContentEditable;
}

function readBufferedEnd(videoEl: HTMLVideoElement): number {
  const buffered = videoEl.buffered;
  if (buffered.length === 0) {
    return 0;
  }
  const time = Number.isFinite(videoEl.currentTime) ? videoEl.currentTime : 0;
  for (let index = 0; index < buffered.length; index += 1) {
    const start = buffered.start(index);
    const end = buffered.end(index);
    if (time >= start && time <= end) {
      return Number.isFinite(end) ? end : 0;
    }
  }
  const lastEnd = buffered.end(buffered.length - 1);
  return Number.isFinite(lastEnd) ? lastEnd : 0;
}

function buildQualityLevels(
  levels: readonly { readonly height: number; readonly name: string }[],
): readonly VideoQualityLevel[] {
  const mapped: VideoQualityLevel[] = levels.map((level, index) => ({
    index,
    height: level.height,
    label: level.height > 0 ? `${level.height}p` : level.name || `Level ${index + 1}`,
  }));
  mapped.sort((a, b) => b.height - a.height);
  return [AUTO_QUALITY_LEVEL, ...mapped];
}

function resolveHlsErrorMessage(data: ErrorData): string {
  const errorCandidate: unknown = data.error;
  if (errorCandidate instanceof Error && errorCandidate.message) {
    return errorCandidate.message;
  }
  if (data.reason) {
    return data.reason;
  }
  return data.details;
}

export function createVideoPlayerMediator(
  options: VideoPlayerMediatorOptions = {},
): VideoPlayerMediator {
  const controlsHideDelayMs = options.controlsHideDelayMs ?? DEFAULT_CONTROLS_HIDE_DELAY_MS;
  const progressHeartbeatIntervalMs =
    options.progressHeartbeatIntervalMs ?? DEFAULT_PROGRESS_HEARTBEAT_INTERVAL_MS;

  const machine = createVideoPlayerMachine();
  const status = ref<VideoPlayerState>(machine.getState());
  const currentTime = ref<number>(0);
  const duration = ref<number>(0);
  const bufferedEnd = ref<number>(0);
  const volume = ref<number>(
    options.initialVolume !== undefined && Number.isFinite(options.initialVolume)
      ? clamp(options.initialVolume, 0, 1)
      : 1,
  );
  const muted = ref<boolean>(options.initialMuted ?? false);
  const isFullscreen = ref<boolean>(false);
  const controlsVisible = ref<boolean>(true);
  const qualities = ref<readonly VideoQualityLevel[]>([AUTO_QUALITY_LEVEL]);
  const activeQualityIndex = ref<number>(-1);
  const errorMessage = ref<string | null>(null);

  const formattedTime = computed<string>(
    () => `${formatSecondsToClock(currentTime.value)} / ${formatSecondsToClock(duration.value)}`,
  );

  let videoElement: HTMLVideoElement | null = null;
  let containerElement: HTMLElement | null = null;
  let hlsInstance: Hls | null = null;
  let pendingSourceUrl: string | null = null;
  let pendingInitialSeek: number | null = null;
  let controlsHideTimer: ReturnType<typeof setTimeout> | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let lastHeartbeatAt = 0;
  let isDestroyed = false;

  const clearControlsHideTimer = (): void => {
    if (controlsHideTimer !== null) {
      clearTimeout(controlsHideTimer);
      controlsHideTimer = null;
    }
  };

  const clearHeartbeatTimer = (): void => {
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  };

  const emitProgressHeartbeat = (): void => {
    lastHeartbeatAt = Date.now();
    if (
      videoElement !== null &&
      Number.isFinite(videoElement.currentTime) &&
      (!machine.matches('ended') || duration.value <= 0)
    ) {
      currentTime.value = videoElement.currentTime;
    }
    if (!options.onProgressHeartbeat) {
      return;
    }
    const seconds = Number.isFinite(currentTime.value)
      ? Math.floor(Math.max(0, currentTime.value))
      : 0;
    void Promise.resolve(options.onProgressHeartbeat(seconds)).catch(() => undefined);
  };

  const maybeEmitThrottledHeartbeat = (): void => {
    if (!machine.matches('playing')) {
      return;
    }
    if (Date.now() - lastHeartbeatAt >= progressHeartbeatIntervalMs) {
      emitProgressHeartbeat();
    }
  };

  const scheduleControlsHide = (): void => {
    clearControlsHideTimer();
    if (!machine.matches('playing')) {
      return;
    }
    controlsHideTimer = setTimeout(() => {
      controlsHideTimer = null;
      if (machine.matches('playing')) {
        controlsVisible.value = false;
      }
    }, controlsHideDelayMs);
  };

  const startHeartbeatTimer = (): void => {
    clearHeartbeatTimer();
    lastHeartbeatAt = Date.now();
    heartbeatTimer = setInterval(() => {
      if (videoElement !== null && Number.isFinite(videoElement.currentTime)) {
        currentTime.value = videoElement.currentTime;
      }
      maybeEmitThrottledHeartbeat();
    }, progressHeartbeatIntervalMs);
  };

  const unsubscribeMachine = machine.subscribe((snapshot) => {
    status.value = snapshot.state;
    if (snapshot.state === 'playing') {
      startHeartbeatTimer();
      scheduleControlsHide();
      return;
    }
    clearHeartbeatTimer();
    clearControlsHideTimer();
    controlsVisible.value = true;
  });

  const destroyHls = (): void => {
    if (hlsInstance !== null) {
      hlsInstance.destroy();
      hlsInstance = null;
    }
  };

  const applyPendingInitialSeek = (videoEl: HTMLVideoElement): void => {
    if (pendingInitialSeek === null) {
      return;
    }
    const maxSeek = duration.value > 0 ? duration.value : pendingInitialSeek;
    const clampedSeek = clamp(pendingInitialSeek, 0, maxSeek);
    pendingInitialSeek = null;
    videoEl.currentTime = clampedSeek;
    currentTime.value = clampedSeek;
  };

  const handleLoadedMetadata = (): void => {
    if (!videoElement) {
      return;
    }
    duration.value = Number.isFinite(videoElement.duration) ? videoElement.duration : 0;
    applyPendingInitialSeek(videoElement);
    if (machine.matches('loading')) {
      machine.send('LOADED');
    }
  };

  const handleCanPlay = (): void => {
    if (machine.matches('loading')) {
      machine.send('LOADED');
      return;
    }
    if (machine.matches('buffering')) {
      machine.send('RESUME');
    }
  };

  const handleDomPlay = (): void => {
    if (machine.matches('paused', 'ended', 'loading')) {
      machine.send('PLAY');
    }
  };

  const handleDomPlaying = (): void => {
    if (machine.matches('buffering')) {
      machine.send('RESUME');
      return;
    }
    if (!machine.matches('playing')) {
      machine.send('PLAY');
    }
  };

  const handleDomPause = (): void => {
    if (videoElement?.ended || machine.matches('ended')) {
      return;
    }
    if (machine.send('PAUSE')) {
      emitProgressHeartbeat();
    }
  };

  const handleDomWaiting = (): void => {
    if (machine.matches('playing')) {
      machine.send('BUFFER');
    }
  };

  const handleDomTimeUpdate = (): void => {
    if (!videoElement) {
      return;
    }
    currentTime.value = Number.isFinite(videoElement.currentTime) ? videoElement.currentTime : 0;
    bufferedEnd.value = readBufferedEnd(videoElement);
    maybeEmitThrottledHeartbeat();
  };

  const handleDomProgress = (): void => {
    if (!videoElement) {
      return;
    }
    bufferedEnd.value = readBufferedEnd(videoElement);
  };

  const handleDomDurationChange = (): void => {
    if (!videoElement) {
      return;
    }
    duration.value = Number.isFinite(videoElement.duration) ? videoElement.duration : 0;
  };

  const handleDomVolumeChange = (): void => {
    if (!videoElement) {
      return;
    }
    volume.value = Number.isFinite(videoElement.volume) ? clamp(videoElement.volume, 0, 1) : 1;
    muted.value = videoElement.muted;
  };

  const handleDomEnded = (): void => {
    if (duration.value > 0) {
      currentTime.value = duration.value;
    } else if (videoElement && Number.isFinite(videoElement.currentTime)) {
      currentTime.value = videoElement.currentTime;
    }
    if (machine.send('END')) {
      emitProgressHeartbeat();
    }
  };

  const handleDomError = (): void => {
    const message = videoElement?.error?.message || 'Unable to play video stream';
    errorMessage.value = message;
    machine.send('FAIL');
  };

  const videoListeners: readonly (readonly [keyof HTMLMediaElementEventMap, () => void])[] = [
    ['loadedmetadata', handleLoadedMetadata],
    ['canplay', handleCanPlay],
    ['play', handleDomPlay],
    ['playing', handleDomPlaying],
    ['pause', handleDomPause],
    ['waiting', handleDomWaiting],
    ['timeupdate', handleDomTimeUpdate],
    ['progress', handleDomProgress],
    ['durationchange', handleDomDurationChange],
    ['volumechange', handleDomVolumeChange],
    ['ended', handleDomEnded],
    ['error', handleDomError],
  ];

  const detachVideoListeners = (videoEl: HTMLVideoElement): void => {
    for (const [eventName, handler] of videoListeners) {
      videoEl.removeEventListener(eventName, handler);
    }
  };

  const attachVideoListeners = (videoEl: HTMLVideoElement): void => {
    for (const [eventName, handler] of videoListeners) {
      videoEl.addEventListener(eventName, handler);
    }
  };

  const syncFullscreenState = (): void => {
    if (typeof document === 'undefined' || !containerElement) {
      isFullscreen.value = false;
      return;
    }
    isFullscreen.value = document.fullscreenElement === containerElement;
  };

  const handleFullscreenChange = (): void => {
    syncFullscreenState();
  };

  const mountSource = (url: string, videoEl: HTMLVideoElement): void => {
    destroyHls();
    if (Hls.isSupported()) {
      const hls = new Hls({
        xhrSetup: (xhr: XMLHttpRequest) => {
          xhr.withCredentials = true;
        },
      });
      hlsInstance = hls;

      hls.on(Hls.Events.MANIFEST_PARSED, (_event, data: ManifestParsedData) => {
        qualities.value = buildQualityLevels(data.levels);
        activeQualityIndex.value = hls.currentLevel;
      });

      hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data: LevelSwitchedData) => {
        if (hls.currentLevel >= 0) {
          activeQualityIndex.value = data.level;
        }
      });

      hls.on(Hls.Events.ERROR, (_event, data: ErrorData) => {
        if (!data.fatal) {
          return;
        }
        errorMessage.value = resolveHlsErrorMessage(data);
        machine.send('FAIL');
      });

      hls.loadSource(url);
      hls.attachMedia(videoEl);
      return;
    }

    if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
      videoEl.src = url;
      if (typeof videoEl.load === 'function') {
        videoEl.load();
      }
      return;
    }

    errorMessage.value = 'HLS playback is not supported in this browser';
    machine.send('FAIL');
  };

  const attachVideoElement = (videoEl: HTMLVideoElement | null): void => {
    if (isDestroyed || videoElement === videoEl) {
      return;
    }
    if (videoElement !== null) {
      detachVideoListeners(videoElement);
      destroyHls();
    }
    videoElement = videoEl;
    if (videoEl === null) {
      return;
    }
    videoEl.volume = volume.value;
    videoEl.muted = muted.value;
    attachVideoListeners(videoEl);
    if (pendingSourceUrl !== null) {
      const urlToMount = pendingSourceUrl;
      pendingSourceUrl = null;
      mountSource(urlToMount, videoEl);
    }
  };

  const attachContainerElement = (containerEl: HTMLElement | null): void => {
    if (isDestroyed) {
      return;
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      if (containerEl !== null) {
        document.addEventListener('fullscreenchange', handleFullscreenChange);
      }
    }
    containerElement = containerEl;
    syncFullscreenState();
  };

  const loadSource = (url: string, initialSeekSeconds?: number): void => {
    if (isDestroyed) {
      return;
    }
    errorMessage.value = null;
    currentTime.value = 0;
    duration.value = 0;
    bufferedEnd.value = 0;
    qualities.value = [AUTO_QUALITY_LEVEL];
    activeQualityIndex.value = -1;
    lastHeartbeatAt = 0;
    pendingInitialSeek =
      initialSeekSeconds !== undefined &&
      Number.isFinite(initialSeekSeconds) &&
      initialSeekSeconds > 0
        ? initialSeekSeconds
        : null;

    destroyHls();
    machine.send('LOAD');

    if (videoElement === null) {
      pendingSourceUrl = url;
      return;
    }
    pendingSourceUrl = null;
    mountSource(url, videoElement);
  };

  const play = async (): Promise<void> => {
    if (isDestroyed || videoElement === null) {
      return;
    }
    if (machine.matches('ended')) {
      videoElement.currentTime = 0;
      currentTime.value = 0;
    }
    try {
      await Promise.resolve(videoElement.play());
      if (machine.matches('paused', 'ended')) {
        machine.send('PLAY');
      }
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'NotAllowedError') {
        if (machine.matches('playing')) {
          machine.send('PAUSE');
        }
        return;
      }
      errorMessage.value = error instanceof Error ? error.message : 'Playback failed';
      machine.send('FAIL');
    }
  };

  const pause = (): void => {
    if (isDestroyed) {
      return;
    }
    if (videoElement !== null && typeof videoElement.pause === 'function') {
      videoElement.pause();
    }
    if (machine.send('PAUSE')) {
      emitProgressHeartbeat();
    }
  };

  const togglePlay = async (): Promise<void> => {
    if (machine.matches('playing', 'buffering')) {
      pause();
      return;
    }
    if (machine.matches('paused', 'ended')) {
      await play();
    }
  };

  const seekTo = (seconds: number): void => {
    if (isDestroyed || !Number.isFinite(seconds)) {
      return;
    }
    const maxTime = duration.value > 0 ? duration.value : Math.max(0, seconds);
    const target = clamp(seconds, 0, maxTime);
    currentTime.value = target;
    if (videoElement !== null) {
      videoElement.currentTime = target;
    }
    if (machine.matches('ended') && duration.value > 0 && target < duration.value) {
      machine.send('PAUSE');
    }
  };

  const skipBy = (deltaSeconds: number): void => {
    if (!Number.isFinite(deltaSeconds)) {
      return;
    }
    seekTo(currentTime.value + deltaSeconds);
  };

  const setVolume = (nextVolume: number): void => {
    if (isDestroyed || !Number.isFinite(nextVolume)) {
      return;
    }
    const clamped = clamp(nextVolume, 0, 1);
    volume.value = clamped;
    if (clamped > 0 && muted.value) {
      muted.value = false;
    }
    if (videoElement !== null) {
      videoElement.volume = clamped;
      videoElement.muted = muted.value;
    }
  };

  const toggleMute = (): void => {
    if (isDestroyed) {
      return;
    }
    muted.value = !muted.value;
    if (videoElement !== null) {
      videoElement.muted = muted.value;
    }
  };

  const setQuality = (index: number): void => {
    if (isDestroyed) {
      return;
    }
    const isValid = index === -1 || qualities.value.some((quality) => quality.index === index);
    if (!isValid) {
      return;
    }
    activeQualityIndex.value = index;
    if (hlsInstance !== null) {
      hlsInstance.currentLevel = index;
    }
  };

  const toggleFullscreen = async (): Promise<void> => {
    if (isDestroyed || typeof document === 'undefined') {
      return;
    }
    try {
      if (document.fullscreenElement) {
        if (typeof document.exitFullscreen === 'function') {
          await Promise.resolve(document.exitFullscreen());
        }
        isFullscreen.value = false;
        return;
      }
      if (containerElement !== null && typeof containerElement.requestFullscreen === 'function') {
        await Promise.resolve(containerElement.requestFullscreen());
        isFullscreen.value = true;
      }
    } catch {
      syncFullscreenState();
    }
  };

  const notifyPointerActivity = (): void => {
    if (isDestroyed) {
      return;
    }
    controlsVisible.value = true;
    scheduleControlsHide();
  };

  const handleKeyboardShortcut = (event: KeyboardEvent): void => {
    if (isDestroyed || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (isEditableTarget(event.target)) {
      return;
    }
    const normalizedKey = event.key.toLowerCase();
    if (event.code === 'Space' || normalizedKey === ' ' || normalizedKey === 'k') {
      event.preventDefault();
      notifyPointerActivity();
      void togglePlay();
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      notifyPointerActivity();
      skipBy(-DEFAULT_SEEK_SKIP_SECONDS);
      return;
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      notifyPointerActivity();
      skipBy(DEFAULT_SEEK_SKIP_SECONDS);
      return;
    }
    if (normalizedKey === 'm') {
      event.preventDefault();
      notifyPointerActivity();
      toggleMute();
      return;
    }
    if (normalizedKey === 'f') {
      event.preventDefault();
      notifyPointerActivity();
      void toggleFullscreen();
    }
  };

  const getSnapshot = (): VideoPlayerStateSnapshot => ({
    status: status.value,
    currentTime: currentTime.value,
    duration: duration.value,
    bufferedEnd: bufferedEnd.value,
    volume: volume.value,
    muted: muted.value,
    isFullscreen: isFullscreen.value,
    controlsVisible: controlsVisible.value,
    qualities: qualities.value,
    activeQualityIndex: activeQualityIndex.value,
    errorMessage: errorMessage.value,
    formattedTime: formattedTime.value,
  });

  const destroy = (): void => {
    if (isDestroyed) {
      return;
    }
    isDestroyed = true;
    clearControlsHideTimer();
    clearHeartbeatTimer();
    unsubscribeMachine();
    if (typeof document !== 'undefined') {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    }
    if (videoElement !== null) {
      detachVideoListeners(videoElement);
      videoElement = null;
    }
    containerElement = null;
    pendingSourceUrl = null;
    pendingInitialSeek = null;
    destroyHls();
  };

  return {
    status: readonly(status),
    currentTime: readonly(currentTime),
    duration: readonly(duration),
    bufferedEnd: readonly(bufferedEnd),
    volume: readonly(volume),
    muted: readonly(muted),
    isFullscreen: readonly(isFullscreen),
    controlsVisible: readonly(controlsVisible),
    qualities: readonly(qualities),
    activeQualityIndex: readonly(activeQualityIndex),
    errorMessage: readonly(errorMessage),
    formattedTime,
    attachVideoElement,
    attachContainerElement,
    loadSource,
    togglePlay,
    play,
    pause,
    seekTo,
    skipBy,
    setVolume,
    toggleMute,
    setQuality,
    toggleFullscreen,
    notifyPointerActivity,
    handleKeyboardShortcut,
    getSnapshot,
    destroy,
  };
}

export function provideVideoPlayer(
  options: VideoPlayerMediatorOptions = {},
): VideoPlayerMediator {
  const mediator = createVideoPlayerMediator(options);
  provide(VIDEO_PLAYER_KEY, mediator);
  onBeforeUnmount(() => {
    mediator.destroy();
  });
  return mediator;
}

export function useVideoPlayer(): VideoPlayerMediator {
  const mediator = inject(VIDEO_PLAYER_KEY);
  if (!mediator) {
    throw new Error(
      'useVideoPlayer() must be called inside a component tree where provideVideoPlayer() has been invoked.',
    );
  }
  return mediator;
}
