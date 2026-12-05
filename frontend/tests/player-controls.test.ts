import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, type Component } from 'vue';
import {
  Maximize,
  Minimize,
  Pause,
  Play,
  Volume,
  VolumeX,
} from 'kubai-icons-vue/line';
import {
  PlayerFullscreenButton,
  PlayerPlayPauseButton,
  PlayerQualityMenu,
  PlayerSeekbar,
  PlayerSkipButton,
  PlayerTimePill,
  PlayerVolumeControl,
} from '@/components/player';
import { provideVideoPlayer, type VideoPlayerMediator } from '@/composables/player';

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

function createMockVideoElement(durationSeconds = 200) {
  const video = document.createElement('video');
  let durationValue = durationSeconds;
  let currentTimeValue = 0;
  let volumeValue = 1;
  let mutedValue = false;
  let bufferedEndValue = 0;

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
      length: bufferedEndValue > 0 ? 1 : 0,
      start: () => 0,
      end: () => bufferedEndValue,
    }),
  });

  video.play = vi.fn(() => {
    video.dispatchEvent(new Event('play'));
    video.dispatchEvent(new Event('playing'));
    return Promise.resolve();
  });

  video.pause = vi.fn(() => {
    video.dispatchEvent(new Event('pause'));
  });

  return {
    video,
    setBufferedEnd: (next: number) => {
      bufferedEndValue = next;
      video.dispatchEvent(new Event('progress'));
    },
    setTime: (next: number) => {
      currentTimeValue = next;
      video.dispatchEvent(new Event('timeupdate'));
    },
  };
}

function mountWithVideoPlayer(
  component: Component,
  props: Record<string, unknown> = {},
  options: { durationSeconds?: number; initialMuted?: boolean; initialVolume?: number } = {},
) {
  let capturedMediator!: VideoPlayerMediator;
  const mockVideo = createMockVideoElement(options.durationSeconds ?? 200);
  const container = document.createElement('div');
  document.body.appendChild(container);

  const Host = defineComponent({
    name: 'VideoPlayerTestHost',
    setup() {
      const mediator = provideVideoPlayer({
        initialMuted: options.initialMuted,
        initialVolume: options.initialVolume,
      });
      mediator.attachVideoElement(mockVideo.video);
      mediator.attachContainerElement(container);
      mediator.loadSource('https://cdn.example.com/lesson.m3u8');
      mockVideo.video.dispatchEvent(new Event('loadedmetadata'));
      capturedMediator = mediator;
      return () => h(component, props);
    },
  });

  const wrapper = mount(Host, {
    attachTo: document.body,
  });

  return {
    wrapper,
    mediator: capturedMediator,
    mockVideo,
    container,
  };
}

describe('player control components', () => {
  beforeEach(() => {
    hlsMockState.supported = true;
    hlsMockState.instances = [];
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  describe('PlayerPlayPauseButton', () => {
    it('toggles mediator.togglePlay() and swaps Play/Pause icons and state classes', async () => {
      const { wrapper, mediator, mockVideo } = mountWithVideoPlayer(PlayerPlayPauseButton);
      const togglePlaySpy = vi.spyOn(mediator, 'togglePlay');

      const button = wrapper.get('button.c-player-play-btn');
      expect(button.attributes('data-kubai-trigger')).toBeDefined();
      expect(button.classes()).toContain('is-paused');
      expect(button.classes()).not.toContain('is-playing');
      expect(button.classes()).not.toContain('is-overlay');
      expect(wrapper.findComponent(Play).exists()).toBe(true);
      expect(wrapper.findComponent(Play).props('variant')).toBe('fill');
      expect(wrapper.findComponent(Play).props('trigger')).toBe('parent');
      expect(wrapper.findComponent(Pause).exists()).toBe(false);

      await button.trigger('click');
      await nextTick();

      expect(togglePlaySpy).toHaveBeenCalledTimes(1);
      expect(button.classes()).toContain('is-playing');
      expect(button.classes()).not.toContain('is-paused');
      expect(wrapper.findComponent(Pause).exists()).toBe(true);
      expect(wrapper.findComponent(Play).exists()).toBe(false);

      mockVideo.video.dispatchEvent(new Event('waiting'));
      await nextTick();
      expect(button.classes()).toContain('is-loading');

      await button.trigger('click');
      await nextTick();
      expect(togglePlaySpy).toHaveBeenCalledTimes(2);
      expect(button.classes()).toContain('is-paused');
      expect(wrapper.findComponent(Play).exists()).toBe(true);
    });

    it('applies is-overlay modifier and 32px icon for overlay variant', () => {
      const { wrapper } = mountWithVideoPlayer(PlayerPlayPauseButton, {
        variant: 'overlay',
      });

      const button = wrapper.get('button.c-player-play-btn');
      expect(button.classes()).toContain('is-overlay');
      expect(wrapper.getComponent(Play).props('size')).toBe(32);
    });
  });

  describe('PlayerSkipButton', () => {
    it('calls mediator.skipBy with negative or positive seconds based on direction', async () => {
      const backwardHost = mountWithVideoPlayer(PlayerSkipButton, {
        direction: 'backward',
      });
      const backwardSpy = vi.spyOn(backwardHost.mediator, 'skipBy');

      const backwardBtn = backwardHost.wrapper.get('button.c-player-skip-btn');
      expect(backwardBtn.classes()).toContain('is-backward');
      expect(backwardBtn.text()).toContain('10s');

      await backwardBtn.trigger('click');
      expect(backwardSpy).toHaveBeenCalledWith(-10);

      const forwardHost = mountWithVideoPlayer(PlayerSkipButton, {
        direction: 'forward',
        seconds: 15,
      });
      const forwardSpy = vi.spyOn(forwardHost.mediator, 'skipBy');

      const forwardBtn = forwardHost.wrapper.get('button.c-player-skip-btn');
      expect(forwardBtn.classes()).toContain('is-forward');
      expect(forwardBtn.text()).toContain('15s');

      await forwardBtn.trigger('click');
      expect(forwardSpy).toHaveBeenCalledWith(15);
    });
  });

  describe('PlayerSeekbar', () => {
    it('supports click and pointer-drag scrubbing with .is-scrubbing, tooltip, buffered width, and keyboard', async () => {
      const { wrapper, mediator, mockVideo } = mountWithVideoPlayer(
        PlayerSeekbar,
        {},
        { durationSeconds: 200 },
      );
      const seekToSpy = vi.spyOn(mediator, 'seekTo');

      const seekbar = wrapper.get('[role="slider"].c-player-seekbar');
      vi.spyOn(seekbar.element, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        right: 200,
        bottom: 24,
        width: 200,
        height: 24,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });

      mockVideo.setBufferedEnd(100);
      await nextTick();
      expect(wrapper.get('.c-player-seekbar__buffered').attributes('style')).toContain('width: 50%');

      await seekbar.trigger('pointerenter', { clientX: 40 });
      expect(seekbar.classes()).toContain('has-hover');
      expect(wrapper.get('.c-player-seekbar__tooltip').text()).toBe('00:40');

      await seekbar.trigger('pointerdown', { button: 0, pointerType: 'mouse', pointerId: 1, clientX: 50 });
      expect(seekbar.classes()).toContain('is-scrubbing');
      expect(seekToSpy).toHaveBeenLastCalledWith(50);
      expect(wrapper.get('.c-player-seekbar__fill').attributes('style')).toContain('width: 25%');

      await seekbar.trigger('pointermove', { pointerId: 1, clientX: 120 });
      expect(seekToSpy).toHaveBeenLastCalledWith(120);
      expect(wrapper.get('.c-player-seekbar__tooltip').text()).toBe('02:00');
      expect(wrapper.get('.c-player-seekbar__fill').attributes('style')).toContain('width: 60%');

      await seekbar.trigger('pointerup', { pointerId: 1, clientX: 140 });
      expect(seekbar.classes()).not.toContain('is-scrubbing');
      expect(seekToSpy).toHaveBeenLastCalledWith(140);

      await seekbar.trigger('click', { clientX: 100 });
      expect(seekToSpy).toHaveBeenLastCalledWith(100);

      await seekbar.trigger('keydown', { key: 'ArrowRight' });
      expect(seekToSpy).toHaveBeenLastCalledWith(105);

      await seekbar.trigger('keydown', { key: 'ArrowLeft' });
      expect(seekToSpy).toHaveBeenLastCalledWith(100);

      await seekbar.trigger('keydown', { key: 'Home' });
      expect(seekToSpy).toHaveBeenLastCalledWith(0);

      await seekbar.trigger('keydown', { key: 'End' });
      expect(seekToSpy).toHaveBeenLastCalledWith(200);
    });
  });

  describe('PlayerVolumeControl', () => {
    it('toggles mute, opens slider on hover/focus, and calls mediator.setVolume()', async () => {
      const { wrapper, mediator } = mountWithVideoPlayer(PlayerVolumeControl);
      const toggleMuteSpy = vi.spyOn(mediator, 'toggleMute');
      const setVolumeSpy = vi.spyOn(mediator, 'setVolume');

      const root = wrapper.get('.c-player-volume');
      const muteBtn = wrapper.get('button.c-player-volume__mute-btn');
      const slider = wrapper.get('input.c-player-volume__slider');

      expect(root.classes()).not.toContain('is-muted');
      expect(root.classes()).not.toContain('has-slider-open');
      expect(wrapper.findComponent(Volume).exists()).toBe(true);

      await root.trigger('pointerenter');
      expect(root.classes()).toContain('has-slider-open');

      await root.trigger('pointerleave');
      expect(root.classes()).not.toContain('has-slider-open');

      await muteBtn.trigger('focusin');
      expect(root.classes()).toContain('has-slider-open');

      await muteBtn.trigger('click');
      await nextTick();
      expect(toggleMuteSpy).toHaveBeenCalledTimes(1);
      expect(root.classes()).toContain('is-muted');
      expect(wrapper.findComponent(VolumeX).exists()).toBe(true);

      await slider.setValue('0.45');
      await nextTick();
      expect(setVolumeSpy).toHaveBeenCalledWith(0.45);
      expect(root.classes()).not.toContain('is-muted');
    });
  });

  describe('PlayerTimePill', () => {
    it('displays mediator.formattedTime and updates reactively', async () => {
      const { wrapper, mockVideo } = mountWithVideoPlayer(
        PlayerTimePill,
        {},
        { durationSeconds: 125 },
      );

      const pill = wrapper.get('.c-player-time-pill');
      expect(pill.text()).toBe('00:00 / 02:05');

      mockVideo.setTime(65);
      await nextTick();
      expect(pill.text()).toBe('01:05 / 02:05');
    });
  });

  describe('PlayerQualityMenu', () => {
    it('toggles .is-open menu, lists qualities, sets selected quality with .is-selected, and closes on Escape', async () => {
      const { wrapper, mediator } = mountWithVideoPlayer(PlayerQualityMenu);
      const setQualitySpy = vi.spyOn(mediator, 'setQuality');

      const hlsInstance = hlsMockState.instances[0];
      expect(hlsInstance).toBeDefined();
      hlsInstance?.emit('hlsManifestParsed', {
        levels: [
          { height: 720, name: '720p' },
          { height: 1080, name: '1080p' },
        ],
      });
      await nextTick();

      const root = wrapper.get('.c-player-quality');
      const trigger = wrapper.get('button.c-player-quality__trigger');

      expect(root.classes()).not.toContain('is-open');
      expect(wrapper.find('[role="menu"]').exists()).toBe(false);

      await trigger.trigger('click');
      expect(root.classes()).toContain('is-open');
      expect(wrapper.find('[role="menu"]').exists()).toBe(true);

      const items = wrapper.findAll('.c-player-quality__option');
      expect(items.map((item) => item.text())).toEqual(['Auto', '1080p', '720p']);
      expect(items[0]?.classes()).toContain('is-selected');

      const option1080 = items[1];
      expect(option1080).toBeDefined();
      await option1080?.trigger('click');
      await nextTick();

      expect(setQualitySpy).toHaveBeenCalledWith(1);
      expect(root.classes()).not.toContain('is-open');

      await trigger.trigger('click');
      expect(root.classes()).toContain('is-open');
      const reopenedItems = wrapper.findAll('.c-player-quality__option');
      expect(reopenedItems[1]?.classes()).toContain('is-selected');

      await root.trigger('keydown', { key: 'Escape' });
      expect(root.classes()).not.toContain('is-open');

      await trigger.trigger('click');
      expect(root.classes()).toContain('is-open');
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await nextTick();
      expect(root.classes()).not.toContain('is-open');
    });
  });

  describe('PlayerFullscreenButton', () => {
    it('calls mediator.toggleFullscreen() and toggles .is-fullscreen and icon', async () => {
      const { wrapper, mediator, container } = mountWithVideoPlayer(PlayerFullscreenButton);

      let fullscreenElementValue: Element | null = null;
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        get: () => fullscreenElementValue,
      });

      container.requestFullscreen = vi.fn(() => {
        fullscreenElementValue = container;
        document.dispatchEvent(new Event('fullscreenchange'));
        return Promise.resolve();
      });

      document.exitFullscreen = vi.fn(() => {
        fullscreenElementValue = null;
        document.dispatchEvent(new Event('fullscreenchange'));
        return Promise.resolve();
      });

      const toggleFullscreenSpy = vi.spyOn(mediator, 'toggleFullscreen');
      const button = wrapper.get('button.c-player-fullscreen-btn');

      expect(button.classes()).not.toContain('is-fullscreen');
      expect(wrapper.findComponent(Maximize).exists()).toBe(true);
      expect(wrapper.findComponent(Minimize).exists()).toBe(false);

      await button.trigger('click');
      await nextTick();

      expect(toggleFullscreenSpy).toHaveBeenCalledTimes(1);
      expect(button.classes()).toContain('is-fullscreen');
      expect(wrapper.findComponent(Minimize).exists()).toBe(true);
      expect(wrapper.findComponent(Maximize).exists()).toBe(false);

      await button.trigger('click');
      await nextTick();

      expect(toggleFullscreenSpy).toHaveBeenCalledTimes(2);
      expect(button.classes()).not.toContain('is-fullscreen');
      expect(wrapper.findComponent(Maximize).exists()).toBe(true);
    });
  });
});
