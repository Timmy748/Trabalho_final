import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import VideoPlayer from '@/components/organisms/VideoPlayer.vue';
import {
  PlayerFullscreenButton,
  PlayerPlayPauseButton,
  PlayerQualityMenu,
  PlayerSeekbar,
  PlayerSkipButton,
  PlayerTimePill,
  PlayerVolumeControl,
} from '@/components/player';

interface MockHlsInstance {
  readonly loadSource: ReturnType<typeof vi.fn>;
  readonly attachMedia: ReturnType<typeof vi.fn>;
  readonly destroy: ReturnType<typeof vi.fn>;
  readonly on: ReturnType<typeof vi.fn>;
  currentLevel: number;
  readonly emit: (event: string, data: unknown) => void;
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

  const MockHls = vi.fn(() => {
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
      emit: (event: string, data: unknown) => {
        const handlers = listeners.get(event) ?? [];
        for (const handler of handlers) {
          handler(event, data);
        }
      },
    };
    hlsMockState.instances.push(instance);
    return instance;
  });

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

function stubVideoElementMethods(video: HTMLVideoElement, durationSeconds = 180) {
  let durationValue = durationSeconds;
  let currentTimeValue = 0;
  let volumeValue = 1;
  let mutedValue = false;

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

  Object.defineProperty(video, 'buffered', {
    configurable: true,
    get: () => ({
      length: 0,
      start: () => 0,
      end: () => 0,
    }),
  });

  const playSpy = vi.fn(() => {
    video.dispatchEvent(new Event('play'));
    video.dispatchEvent(new Event('playing'));
    return Promise.resolve();
  });

  const pauseSpy = vi.fn(() => {
    video.dispatchEvent(new Event('pause'));
  });

  video.play = playSpy;
  video.pause = pauseSpy;

  return {
    playSpy,
    pauseSpy,
    setTime: (seconds: number) => {
      currentTimeValue = seconds;
      video.dispatchEvent(new Event('timeupdate'));
    },
  };
}

describe('VideoPlayer organism', () => {
  beforeEach(() => {
    hlsMockState.supported = true;
    hlsMockState.instances = [];
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('renders video element, center overlay, bottom gradient bar, and all 7 mediator controls', () => {
    const wrapper = mount(VideoPlayer, {
      props: {
        src: 'https://cdn.example.com/lesson-1/master.m3u8',
        poster: 'https://cdn.example.com/poster.jpg',
        title: 'Introdução ao Curso',
      },
      attachTo: document.body,
    });

    const root = wrapper.get('.c-video-player');
    expect(root.attributes('tabindex')).toBe('0');
    expect(root.classes()).toContain('is-loading');

    const video = wrapper.get('video.c-video-player__video');
    expect(video.attributes('poster')).toBe('https://cdn.example.com/poster.jpg');

    const centerOverlay = wrapper.get('.c-video-player__center-overlay');
    const centerSkipButtons = centerOverlay.findAll('button.c-player-skip-btn');
    expect(centerSkipButtons).toHaveLength(2);
    expect(centerSkipButtons[0]?.classes()).toContain('is-backward');
    expect(centerSkipButtons[1]?.classes()).toContain('is-forward');
    expect(wrapper.findAllComponents(PlayerSkipButton)).toHaveLength(2);
    expect(centerOverlay.get('.c-player-play-btn').classes()).toContain('is-overlay');

    const bottomBar = wrapper.get('.c-video-player__bottom-bar');
    expect(bottomBar.findComponent(PlayerSeekbar).exists()).toBe(true);
    expect(bottomBar.findComponent(PlayerPlayPauseButton).exists()).toBe(true);
    expect(bottomBar.get('.c-player-play-btn').classes()).not.toContain('is-overlay');
    expect(bottomBar.findComponent(PlayerVolumeControl).exists()).toBe(true);
    expect(bottomBar.findComponent(PlayerTimePill).exists()).toBe(true);
    expect(bottomBar.findComponent(PlayerQualityMenu).exists()).toBe(true);
    expect(bottomBar.findComponent(PlayerFullscreenButton).exists()).toBe(true);

    wrapper.unmount();
  });

  it('calls loadSource when src is provided and reloads when src or initialSeekSeconds changes', async () => {
    const wrapper = mount(VideoPlayer, {
      props: {
        src: 'https://cdn.example.com/lesson-1/master.m3u8',
        initialSeekSeconds: 24,
      },
      attachTo: document.body,
    });

    expect(hlsMockState.instances).toHaveLength(1);
    const firstHls = hlsMockState.instances[0];
    expect(firstHls).toBeDefined();
    expect(firstHls?.loadSource).toHaveBeenCalledWith('https://cdn.example.com/lesson-1/master.m3u8');

    const videoEl = wrapper.get('video').element as HTMLVideoElement;
    expect(firstHls?.attachMedia).toHaveBeenCalledWith(videoEl);

    stubVideoElementMethods(videoEl, 300);
    videoEl.dispatchEvent(new Event('loadedmetadata'));
    await nextTick();

    expect(videoEl.currentTime).toBe(24);
    expect(wrapper.get('.c-video-player').classes()).toContain('is-paused');

    await wrapper.setProps({
      src: 'https://cdn.example.com/lesson-2/master.m3u8',
      initialSeekSeconds: 45,
    });
    await nextTick();

    expect(firstHls?.destroy).toHaveBeenCalledTimes(1);
    expect(hlsMockState.instances).toHaveLength(2);
    const secondHls = hlsMockState.instances[1];
    expect(secondHls?.loadSource).toHaveBeenCalledWith('https://cdn.example.com/lesson-2/master.m3u8');

    videoEl.dispatchEvent(new Event('loadedmetadata'));
    await nextTick();
    expect(videoEl.currentTime).toBe(45);

    wrapper.unmount();
  });

  it('displays friendly status states when videoStatus is processing or src is null', async () => {
    const wrapper = mount(VideoPlayer, {
      props: {
        src: null,
        videoStatus: 'processing',
      },
      attachTo: document.body,
    });

    expect(hlsMockState.instances).toHaveLength(0);
    expect(wrapper.get('.c-video-player').classes()).toContain('is-unavailable');
    const statusOverlay = wrapper.get('.c-video-player__status-overlay');
    expect(statusOverlay.text()).toContain('Processando vídeo');
    expect(statusOverlay.find('.c-video-player__spinner').exists()).toBe(true);

    await wrapper.setProps({
      src: null,
      videoStatus: 'pending',
    });
    await nextTick();

    expect(hlsMockState.instances).toHaveLength(0);
    expect(wrapper.get('.c-video-player__status-overlay').text()).toContain('Vídeo na fila de processamento');
    expect(wrapper.get('.c-video-player__status-overlay').find('.c-video-player__spinner').exists()).toBe(true);

    await wrapper.setProps({
      src: null,
      videoStatus: 'failed',
    });
    await nextTick();

    expect(hlsMockState.instances).toHaveLength(0);
    expect(wrapper.get('.c-video-player').classes()).toContain('is-error');
    expect(wrapper.get('.c-video-player__status-overlay').text()).toContain('Falha no processamento');

    await wrapper.setProps({
      src: null,
      videoStatus: null,
    });
    await nextTick();

    expect(hlsMockState.instances).toHaveLength(0);
    expect(wrapper.get('.c-video-player__status-overlay').text()).toContain('Vídeo indisponível');

    await wrapper.setProps({
      src: 'https://cdn.example.com/ready.m3u8',
      videoStatus: 'ready',
    });
    await nextTick();

    expect(hlsMockState.instances).toHaveLength(1);
    expect(wrapper.find('.c-video-player__status-overlay').exists()).toBe(false);
    expect(wrapper.get('.c-video-player').classes()).not.toContain('is-unavailable');

    wrapper.unmount();
  });

  it('emits progressUpdate on heartbeat, ended on completion, and error on fatal failure', async () => {
    const wrapper = mount(VideoPlayer, {
      props: {
        src: 'https://cdn.example.com/lesson/master.m3u8',
      },
      attachTo: document.body,
    });

    const videoEl = wrapper.get('video').element as HTMLVideoElement;
    const controls = stubVideoElementMethods(videoEl, 120);
    videoEl.dispatchEvent(new Event('loadedmetadata'));
    await nextTick();

    await wrapper.get('.c-video-player__center-overlay button.c-player-play-btn').trigger('click');
    await nextTick();
    expect(wrapper.get('.c-video-player').classes()).toContain('is-playing');

    videoEl.dispatchEvent(new Event('waiting'));
    await nextTick();
    expect(wrapper.get('.c-video-player').classes()).toContain('is-buffering');
    expect(wrapper.find('.c-video-player__buffering').exists()).toBe(true);

    videoEl.dispatchEvent(new Event('playing'));
    await nextTick();
    expect(wrapper.get('.c-video-player').classes()).toContain('is-playing');
    expect(wrapper.find('.c-video-player__buffering').exists()).toBe(false);

    controls.setTime(15.8);
    vi.advanceTimersByTime(5000);
    await nextTick();

    const progressEmissions = wrapper.emitted('progressUpdate');
    expect(progressEmissions).toBeDefined();
    expect(progressEmissions?.at(-1)).toEqual([15]);

    videoEl.dispatchEvent(new Event('ended'));
    await nextTick();

    expect(wrapper.emitted('ended')).toHaveLength(1);
    expect(progressEmissions?.at(-1)).toEqual([120]);

    const hls = hlsMockState.instances[0];
    hls?.emit('hlsError', {
      fatal: true,
      type: 'networkError',
      details: 'manifestLoadError',
      reason: 'Manifest request failed',
    });
    await nextTick();

    expect(wrapper.get('.c-video-player').classes()).toContain('is-error');
    expect(wrapper.emitted('error')).toEqual([['Manifest request failed']]);

    wrapper.unmount();
  });

  it('invokes togglePlay on Space keyboard shortcut and tracks pointer activity visibility', async () => {
    const wrapper = mount(VideoPlayer, {
      props: {
        src: 'https://cdn.example.com/lesson/master.m3u8',
      },
      attachTo: document.body,
    });

    const videoEl = wrapper.get('video').element as HTMLVideoElement;
    const controls = stubVideoElementMethods(videoEl, 100);
    videoEl.dispatchEvent(new Event('loadedmetadata'));
    await nextTick();

    const root = wrapper.get('.c-video-player');
    expect(root.classes()).toContain('is-paused');
    expect(root.classes()).toContain('has-controls-visible');

    await root.trigger('keydown', { key: ' ', code: 'Space' });
    await nextTick();

    expect(controls.playSpy).toHaveBeenCalledTimes(1);
    expect(root.classes()).toContain('is-playing');

    vi.advanceTimersByTime(3100);
    await nextTick();
    expect(root.classes()).not.toContain('has-controls-visible');

    await root.trigger('pointermove');
    await nextTick();
    expect(root.classes()).toContain('has-controls-visible');

    await root.trigger('keydown', { key: ' ', code: 'Space' });
    await nextTick();

    expect(controls.pauseSpy).toHaveBeenCalledTimes(1);
    expect(root.classes()).toContain('is-paused');

    let fullscreenElementValue: Element | null = null;
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElementValue,
    });
    const rootEl = root.element as HTMLElement;
    rootEl.requestFullscreen = vi.fn(() => {
      fullscreenElementValue = rootEl;
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    });

    await wrapper.get('button.c-player-fullscreen-btn').trigger('click');
    await nextTick();
    expect(root.classes()).toContain('is-fullscreen');

    wrapper.unmount();
  });
});
