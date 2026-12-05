import { createStateMachine, type StateMachine } from './create-state-machine';

export type VideoPlayerState =
  | 'idle'
  | 'loading'
  | 'paused'
  | 'playing'
  | 'buffering'
  | 'ended'
  | 'error';

export type VideoPlayerEvent =
  | 'LOAD'
  | 'LOADED'
  | 'PLAY'
  | 'PAUSE'
  | 'BUFFER'
  | 'RESUME'
  | 'END'
  | 'FAIL'
  | 'RESET';

export type VideoPlayerMachine = StateMachine<VideoPlayerState, VideoPlayerEvent>;

export function createVideoPlayerMachine(): VideoPlayerMachine {
  return createStateMachine<VideoPlayerState, VideoPlayerEvent>({
    initial: 'idle',
    context: undefined,
    transitions: {
      idle: {
        LOAD: 'loading',
        FAIL: 'error',
        RESET: 'idle',
      },
      loading: {
        LOADED: 'paused',
        PLAY: 'playing',
        LOAD: 'loading',
        FAIL: 'error',
        RESET: 'idle',
      },
      paused: {
        PLAY: 'playing',
        BUFFER: 'buffering',
        LOAD: 'loading',
        END: 'ended',
        FAIL: 'error',
        RESET: 'idle',
      },
      playing: {
        PAUSE: 'paused',
        BUFFER: 'buffering',
        END: 'ended',
        LOAD: 'loading',
        FAIL: 'error',
        RESET: 'idle',
      },
      buffering: {
        RESUME: 'playing',
        PLAY: 'playing',
        PAUSE: 'paused',
        END: 'ended',
        LOAD: 'loading',
        FAIL: 'error',
        RESET: 'idle',
      },
      ended: {
        PLAY: 'playing',
        PAUSE: 'paused',
        LOAD: 'loading',
        FAIL: 'error',
        RESET: 'idle',
      },
      error: {
        LOAD: 'loading',
        RESET: 'idle',
      },
    },
  });
}
