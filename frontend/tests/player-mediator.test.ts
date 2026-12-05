import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, type VNode } from 'vue';
import {
  VIDEO_PLAYER_KEY,
  createVideoPlayerMediator,
  provideVideoPlayer,
  useVideoPlayer,
  type VideoPlayerMediator,
} from '@/composables/player';
import { createVideoPlayerMachine } from '@/machines/video-player-machine';

interface MockHlsInstance {
  readonly loadSource: ReturnType<typeof vi.fn>;
  readonly attachMedia: ReturnType<typeof vi.fn>;
  readonly destroy: ReturnType<typeof vi.fn>;
  readonly on: ReturnType<typeof vi.fn>;
  currentLevel: number;
  readonly emit: (event: string, data: unknown) => void;
  readonly config: { xhrSetup?: (xhr: XMLHttpRequest, url: string) => void };
}

const hlsMockState = vi.hoisted(() => ({
  supported: true,
  instances: [] as MockHlsInstance[],
}));

vi.mock('hls.js', () => {
  const Events = {
    MANIFEST_PARSED: 'hlsManifestParsed',
    LEVEL_SWITCHED: 'hlsLevelSwitched',
    ERROR: 'hlsError',
  } as const;

  const ErrorTypes = {
    NETWORK_ERROR: 'networkError',
    MEDIA_ERROR: 'mediaError',
    OTHER_ERROR: 'otherError',
  } as const;

  const MockHls = vi.fn(
    (config: { xhrSetup?: (xhr: XMLHttpRequest, url: string) => void } = {}) => {
      const listeners = new Map<string, Array<(event: string, data: unknown) => void>>();
      const instance: MockHlsInstance = {
        loadSource: vi.fn(),
        attachMedia: vi.fn(),
        destroy: vi.fn(),
        on: vi.fn((event: string, handler: (event: string, data: unknown) => void) => {
          const existing = listeners.get(event) ?? [];
          existing.push(handler);
          listeners.set(event, existing);
        }),
        currentLevel: -1,
        config,
        emit: (event: string, data: unknown) => {
          const handlers = listeners.get(event) ?? [];
          for (const handler of handlers) {
            handler(event, data);
          }
        },
      };
      hlsMockState.instances.push(instance);
      return instance;
    },
  );

  Object.assign(MockHls, {
    isSupported: () => hlsMockState.supported,
    Events,
    ErrorTypes,
  });

  return {
    default: MockHls,
    Events,
    ErrorTypes,
  };
});

function createMockVideoElement(options: { duration?: number; canPlayNativeHls?: boolean } = {}) {
  const video = document.createElement('video');
  let durationValue = options.duration ?? 1440;
  let currentTimeValue = 0;
  let volumeValue = 1;
  let mutedValue = false;
  let endedValue = false;

  Object.defineProperty(video, 'duration', {
    configurable: true,
    get: () => durationValue,
    set: (next: number) => {
      durationValue = next;
    },
  });

  Object.defineProperty(video, 'currentTime', {
    configurable: true,
    get: () => currentTimeValue,
    set: (next: number) => {
      currentTimeValue = next;
    },
  });

  Object.defineProperty(video, 'volume', {
    configurable: true,
    get: () => volumeValue,
    set: (next: number) => {
      volumeValue = next;
    },
  });

  Object.defineProperty(video, 'muted', {
    configurable: true,
    get: () => mutedValue,
    set: (next: boolean) => {
      mutedValue = next;
    },
  });

  Object.defineProperty(video, 'ended', {
    configurable: true,
    get: () => endedValue,
    set: (next: boolean) => {
      endedValue = next;
    },
  });

  const playMock = vi.fn(() => Promise.resolve());
  const pauseMock = vi.fn();
  const loadMock = vi.fn();
  const canPlayTypeMock = vi.fn((type: string) =>
    options.canPlayNativeHls && type === 'application/vnd.apple.mpegurl' ? 'maybe' : '',
  );

  video.play = playMock;
  video.pause = pauseMock;
  video.load = loadMock;
  video.canPlayType = canPlayTypeMock;

  return {
    video,
    playMock,
    pauseMock,
    loadMock,
    setCurrentTime: (next: number) => {
      currentTimeValue = next;
    },
    setEnded: (next: boolean) => {
      endedValue = next;
    },
  };
}

describe('createVideoPlayerMachine', () => {
  it('supports the full playback lifecycle transitions', () => {
    const machine = createVideoPlayerMachine();

    expect(machine.getState()).toBe('idle');
    expect(machine.can('PAUSE')).toBe(false);
    expect(machine.send('PAUSE')).toBe(false);

    expect(machine.send('LOAD')).toBe(true);
    expect(machine.getState()).toBe('loading');

    expect(machine.send('LOADED')).toBe(true);
    expect(machine.getState()).toBe('paused');

    expect(machine.send('PLAY')).toBe(true);
    expect(machine.getState()).toBe('playing');

    expect(machine.send('BUFFER')).toBe(true);
    expect(machine.getState()).toBe('buffering');

    expect(machine.send('PAUSE')).toBe(true);
    expect(machine.getState()).toBe('paused');

    expect(machine.send('END')).toBe(true);
    expect(machine.getState()).toBe('ended');

    expect(machine.send('FAIL')).toBe(true);
    expect(machine.getState()).toBe('error');

    expect(machine.send('LOAD')).toBe(true);
    expect(machine.getState()).toBe('loading');

    expect(machine.send('RESET')).toBe(true);
    expect(machine.getState()).toBe('idle');
  });

  it('transitions from buffering to playing via RESUME and replays from ended', () => {
    const machine = createVideoPlayerMachine();

    machine.send('LOAD');
    machine.send('LOADED');
    machine.send('PLAY');
    machine.send('BUFFER');
    expect(machine.send('RESUME')).toBe(true);
    expect(machine.getState()).toBe('playing');

    expect(machine.send('END')).toBe(true);
    expect(machine.send('PLAY')).toBe(true);
    expect(machine.getState()).toBe('playing');
  });
});

describe('createVideoPlayerMediator', () => {
  beforeEach(() => {
    hlsMockState.supported = true;
    hlsMockState.instances.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('configures hls.js with credentials, parses sorted qualities, and tracks formattedTime', () => {
    const mediator = createVideoPlayerMediator();
    const { video } = createMockVideoElement({ duration: 1440 });

    expect(mediator.status.value).toBe('idle');
    expect(mediator.formattedTime.value).toBe('00:00 / 00:00');
    expect(mediator.qualities.value).toEqual([{ index: -1, height: 0, label: 'Auto' }]);

    mediator.attachVideoElement(video);
    mediator.loadSource('/api/v1/lessons/intro/stream/master.m3u8', 95);

    expect(mediator.status.value).toBe('loading');
    expect(hlsMockState.instances).toHaveLength(1);
    const hls = hlsMockState.instances[0];
    expect(hls).toBeDefined();
    expect(hls?.loadSource).toHaveBeenCalledWith('/api/v1/lessons/intro/stream/master.m3u8');
    expect(hls?.attachMedia).toHaveBeenCalledWith(video);

    const mockXhr = { withCredentials: false } as XMLHttpRequest;
    hls?.config.xhrSetup?.(mockXhr, '/api/v1/lessons/intro/stream/master.m3u8');
    expect(mockXhr.withCredentials).toBe(true);

    hls?.emit('hlsManifestParsed', {
      levels: [
        { height: 720, name: '720p' },
        { height: 1080, name: '1080p' },
      ],
    });

    expect(mediator.qualities.value).toEqual([
      { index: -1, height: 0, label: 'Auto' },
      { index: 1, height: 1080, label: '1080p' },
      { index: 0, height: 720, label: '720p' },
    ]);

    video.dispatchEvent(new Event('loadedmetadata'));
    expect(mediator.status.value).toBe('paused');
    expect(mediator.duration.value).toBe(1440);
    expect(mediator.currentTime.value).toBe(95);
    expect(video.currentTime).toBe(95);
    expect(mediator.formattedTime.value).toBe('01:35 / 24:00');

    mediator.seekTo(0);
    expect(mediator.formattedTime.value).toBe('00:00 / 24:00');

    mediator.destroy();
    expect(hls?.destroy).toHaveBeenCalledTimes(1);
  });

  it('controls playback, seeking, skipping, volume, mute, and quality switching', async () => {
    const mediator = createVideoPlayerMediator();
    const { video, playMock, pauseMock } = createMockVideoElement({ duration: 300 });
    mediator.attachVideoElement(video);
    mediator.loadSource('https://cdn.example.com/master.m3u8');

    const hls = hlsMockState.instances[0];
    hls?.emit('hlsManifestParsed', {
      levels: [
        { height: 720, name: '720p' },
        { height: 1080, name: '1080p' },
      ],
    });
    video.dispatchEvent(new Event('loadedmetadata'));

    await mediator.togglePlay();
    expect(playMock).toHaveBeenCalledTimes(1);
    expect(mediator.status.value).toBe('playing');

    mediator.seekTo(120);
    expect(mediator.currentTime.value).toBe(120);
    expect(video.currentTime).toBe(120);

    mediator.skipBy(15);
    expect(mediator.currentTime.value).toBe(135);

    mediator.skipBy(-200);
    expect(mediator.currentTime.value).toBe(0);

    mediator.seekTo(500);
    expect(mediator.currentTime.value).toBe(300);

    mediator.setVolume(0.45);
    expect(mediator.volume.value).toBe(0.45);
    expect(video.volume).toBe(0.45);

    mediator.setVolume(2);
    expect(mediator.volume.value).toBe(1);

    mediator.toggleMute();
    expect(mediator.muted.value).toBe(true);
    expect(video.muted).toBe(true);

    mediator.setVolume(0.6);
    expect(mediator.muted.value).toBe(false);
    expect(mediator.volume.value).toBe(0.6);

    mediator.setQuality(1);
    expect(mediator.activeQualityIndex.value).toBe(1);
    expect(hls?.currentLevel).toBe(1);

    mediator.setQuality(99);
    expect(mediator.activeQualityIndex.value).toBe(1);

    await mediator.togglePlay();
    expect(pauseMock).toHaveBeenCalledTimes(1);
    expect(mediator.status.value).toBe('paused');

    mediator.destroy();
  });

  it('emits onProgressHeartbeat throttled during playback and immediately on pause and ended', async () => {
    vi.useFakeTimers();
    const onProgressHeartbeat = vi.fn();
    const mediator = createVideoPlayerMediator({
      onProgressHeartbeat,
      progressHeartbeatIntervalMs: 5000,
    });
    const { video, setCurrentTime, setEnded } = createMockVideoElement({ duration: 200 });
    mediator.attachVideoElement(video);
    mediator.loadSource('https://cdn.example.com/master.m3u8');
    video.dispatchEvent(new Event('loadedmetadata'));

    await mediator.play();
    expect(onProgressHeartbeat).not.toHaveBeenCalled();

    setCurrentTime(4.8);
    vi.advanceTimersByTime(3000);
    video.dispatchEvent(new Event('timeupdate'));
    expect(onProgressHeartbeat).not.toHaveBeenCalled();

    setCurrentTime(5.6);
    vi.advanceTimersByTime(2000);
    video.dispatchEvent(new Event('timeupdate'));
    expect(onProgressHeartbeat).toHaveBeenCalledTimes(1);
    expect(onProgressHeartbeat).toHaveBeenLastCalledWith(5);

    setCurrentTime(18.9);
    mediator.pause();
    expect(onProgressHeartbeat).toHaveBeenCalledTimes(2);
    expect(onProgressHeartbeat).toHaveBeenLastCalledWith(18);

    await mediator.play();
    setCurrentTime(200);
    setEnded(true);
    video.dispatchEvent(new Event('ended'));
    expect(mediator.status.value).toBe('ended');
    expect(onProgressHeartbeat).toHaveBeenCalledTimes(3);
    expect(onProgressHeartbeat).toHaveBeenLastCalledWith(200);

    mediator.destroy();
  });

  it('handles keyboard shortcuts, pointer idle auto-hide, fullscreen, and fatal HLS errors', async () => {
    vi.useFakeTimers();
    const mediator = createVideoPlayerMediator({ controlsHideDelayMs: 2500 });
    const { video } = createMockVideoElement({ duration: 120 });
    const container = document.createElement('div');
    const requestFullscreenMock = vi.fn(() => Promise.resolve());
    const exitFullscreenMock = vi.fn(() => Promise.resolve());

    Object.defineProperty(container, 'requestFullscreen', {
      configurable: true,
      value: requestFullscreenMock,
    });
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      value: exitFullscreenMock,
    });
    let fullscreenTarget: Element | null = null;
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenTarget,
    });

    mediator.attachContainerElement(container);
    mediator.attachVideoElement(video);
    mediator.loadSource('https://cdn.example.com/master.m3u8');
    video.dispatchEvent(new Event('loadedmetadata'));

    const spaceEvent = new KeyboardEvent('keydown', { key: ' ', code: 'Space', cancelable: true });
    mediator.handleKeyboardShortcut(spaceEvent);
    await Promise.resolve();
    expect(spaceEvent.defaultPrevented).toBe(true);
    expect(mediator.status.value).toBe('playing');

    vi.advanceTimersByTime(2500);
    expect(mediator.controlsVisible.value).toBe(false);

    mediator.notifyPointerActivity();
    expect(mediator.controlsVisible.value).toBe(true);

    mediator.handleKeyboardShortcut(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(mediator.currentTime.value).toBe(10);

    mediator.handleKeyboardShortcut(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    expect(mediator.currentTime.value).toBe(0);

    mediator.handleKeyboardShortcut(new KeyboardEvent('keydown', { key: 'm' }));
    expect(mediator.muted.value).toBe(true);

    mediator.handleKeyboardShortcut(new KeyboardEvent('keydown', { key: 'f' }));
    await Promise.resolve();
    expect(requestFullscreenMock).toHaveBeenCalledTimes(1);
    expect(mediator.isFullscreen.value).toBe(true);

    fullscreenTarget = container;
    await mediator.toggleFullscreen();
    expect(exitFullscreenMock).toHaveBeenCalledTimes(1);
    expect(mediator.isFullscreen.value).toBe(false);

    const input = document.createElement('input');
    const ignoredEvent = new KeyboardEvent('keydown', { key: 'k', cancelable: true });
    Object.defineProperty(ignoredEvent, 'target', { value: input });
    mediator.handleKeyboardShortcut(ignoredEvent);
    expect(ignoredEvent.defaultPrevented).toBe(false);
    expect(mediator.status.value).toBe('playing');

    const hls = hlsMockState.instances[0];
    hls?.emit('hlsError', {
      fatal: true,
      details: 'manifestLoadError',
      error: new Error('Stream unavailable'),
    });
    expect(mediator.status.value).toBe('error');
    expect(mediator.errorMessage.value).toBe('Stream unavailable');
    expect(mediator.controlsVisible.value).toBe(true);

    mediator.destroy();
  });

  it('falls back to native HLS when Hls.isSupported returns false', () => {
    hlsMockState.supported = false;
    const mediator = createVideoPlayerMediator();
    const { video, loadMock } = createMockVideoElement({ canPlayNativeHls: true });

    mediator.attachVideoElement(video);
    mediator.loadSource('https://cdn.example.com/safari.m3u8');

    expect(hlsMockState.instances).toHaveLength(0);
    expect(video.src).toContain('safari.m3u8');
    expect(loadMock).toHaveBeenCalledTimes(1);

    mediator.destroy();
  });
});

function createSetupComponent(setupFn: () => () => VNode) {
  return defineComponent({
    setup() {
      return setupFn();
    },
  });
}

describe('provideVideoPlayer / useVideoPlayer', () => {
  it('throws an explicit descriptive error when useVideoPlayer is called without a provider', () => {
    const OrphanConsumer = createSetupComponent(() => {
      useVideoPlayer();
      return () => h('div');
    });

    expect(() => mount(OrphanConsumer)).toThrowError(
      /useVideoPlayer\(\) must be called inside a component tree where provideVideoPlayer\(\) has been invoked\./,
    );
  });

  it('provides and injects the mediator instance and destroys it on unmount', () => {
    let providedMediator: VideoPlayerMediator | undefined;
    let injectedMediator: VideoPlayerMediator | undefined;

    const ChildConsumer = createSetupComponent(() => {
      const mediator = useVideoPlayer();
      injectedMediator = mediator;
      return () => h('div', { 'data-status': mediator.status.value });
    });

    const ParentProvider = createSetupComponent(() => {
      providedMediator = provideVideoPlayer({ initialVolume: 0.75 });
      return () => h(ChildConsumer);
    });

    const wrapper = mount(ParentProvider);
    expect(providedMediator).toBeDefined();
    expect(injectedMediator).toBe(providedMediator);
    expect(injectedMediator?.volume.value).toBe(0.75);
    expect(typeof VIDEO_PLAYER_KEY).toBe('symbol');

    const destroySpy = vi.spyOn(providedMediator as VideoPlayerMediator, 'destroy');
    wrapper.unmount();
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });
});
