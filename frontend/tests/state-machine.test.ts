import { describe, expect, it, vi } from 'vitest';
import { createStateMachine, useStateMachine } from '@/machines/create-state-machine';

type PlayerState = 'idle' | 'loading' | 'playing' | 'paused' | 'error';
type PlayerEvent = 'LOAD' | 'READY' | 'PLAY' | 'PAUSE' | 'FAIL' | 'RETRY';

interface PlayerContext {
  videoId: string | null;
  retries: number;
  maxRetries: number;
}

type PlayerPayload = { videoId?: string; forceFail?: boolean };

function createPlayerMachine() {
  return createStateMachine<PlayerState, PlayerEvent, PlayerContext, PlayerPayload>({
    initial: 'idle',
    context: {
      videoId: null,
      retries: 0,
      maxRetries: 2,
    },
    transitions: {
      idle: {
        LOAD: {
          target: 'loading',
          guard: (_ctx, payload) => Boolean(payload?.videoId),
          action: (ctx, payload) => ({
            ...ctx,
            videoId: payload?.videoId ?? null,
          }),
        },
      },
      loading: {
        READY: 'playing',
        FAIL: [
          {
            target: 'error',
            guard: (ctx) => ctx.retries >= ctx.maxRetries,
          },
          {
            target: 'paused',
            action: (ctx) => ({
              ...ctx,
              retries: ctx.retries + 1,
            }),
          },
        ],
      },
      playing: {
        PAUSE: 'paused',
        FAIL: 'error',
      },
      paused: {
        PLAY: 'playing',
        RETRY: {
          target: 'loading',
          guard: (ctx) => ctx.retries < ctx.maxRetries,
          action: (ctx) => ({
            ...ctx,
            retries: ctx.retries + 1,
          }),
        },
      },
      error: {
        RETRY: {
          target: 'loading',
          guard: (ctx) => ctx.retries < ctx.maxRetries,
        },
      },
    },
  });
}

describe('createStateMachine', () => {
  it('starts in initial state with initial context and supports matches', () => {
    const machine = createPlayerMachine();

    expect(machine.initial).toBe('idle');
    expect(machine.getState()).toBe('idle');
    expect(machine.getContext()).toEqual({
      videoId: null,
      retries: 0,
      maxRetries: 2,
    });
    expect(machine.matches('idle')).toBe(true);
    expect(machine.matches('playing', 'paused')).toBe(false);
  });

  it('transitions cleanly and updates context on guarded and direct transitions', () => {
    const machine = createPlayerMachine();

    expect(machine.can('LOAD')).toBe(false);
    expect(machine.send('LOAD')).toBe(false);
    expect(machine.getState()).toBe('idle');

    expect(machine.can('LOAD', { videoId: 'lesson-1' })).toBe(true);
    expect(machine.send('LOAD', { videoId: 'lesson-1' })).toBe(true);
    expect(machine.getState()).toBe('loading');
    expect(machine.getContext().videoId).toBe('lesson-1');

    expect(machine.send('READY')).toBe(true);
    expect(machine.getState()).toBe('playing');

    expect(machine.send('PAUSE')).toBe(true);
    expect(machine.getState()).toBe('paused');
    expect(machine.matches('paused', 'playing')).toBe(true);
  });

  it('blocks undefined transitions for current state without altering state or context', () => {
    const machine = createPlayerMachine();
    const listener = vi.fn();
    machine.subscribe(listener);

    expect(machine.can('PAUSE')).toBe(false);
    expect(machine.send('PAUSE')).toBe(false);
    expect(machine.getState()).toBe('idle');
    expect(listener).not.toHaveBeenCalled();
  });

  it('evaluates ordered transition arrays and picks the first matching guard', () => {
    const machine = createPlayerMachine();
    machine.send('LOAD', { videoId: 'lesson-2' });

    expect(machine.send('FAIL')).toBe(true);
    expect(machine.getState()).toBe('paused');
    expect(machine.getContext().retries).toBe(1);

    expect(machine.send('RETRY')).toBe(true);
    expect(machine.getState()).toBe('loading');
    expect(machine.getContext().retries).toBe(2);

    expect(machine.send('FAIL')).toBe(true);
    expect(machine.getState()).toBe('error');
    expect(machine.can('RETRY')).toBe(false);
    expect(machine.send('RETRY')).toBe(false);
  });

  it('preserves context when action returns void and notifies subscribers until unsubscribed', () => {
    const sideEffect = vi.fn();
    const listener = vi.fn();

    const machine = createStateMachine<'off' | 'on', 'TOGGLE', { count: number }>({
      initial: 'off',
      context: { count: 10 },
      transitions: {
        off: {
          TOGGLE: {
            target: 'on',
            action: (ctx) => {
              sideEffect(ctx.count);
            },
          },
        },
        on: {
          TOGGLE: 'off',
        },
      },
    });

    const unsubscribe = machine.subscribe(listener);
    expect(machine.send('TOGGLE')).toBe(true);
    expect(sideEffect).toHaveBeenCalledWith(10);
    expect(machine.getContext()).toEqual({ count: 10 });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({
      state: 'on',
      context: { count: 10 },
    });

    unsubscribe();
    expect(machine.send('TOGGLE')).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('supports default undefined context type parameter cleanly', () => {
    const machine = createStateMachine<'idle' | 'done', 'FINISH'>({
      initial: 'idle',
      context: undefined,
      transitions: {
        idle: {
          FINISH: 'done',
        },
      },
    });

    expect(machine.getContext()).toBeUndefined();
    expect(machine.send('FINISH')).toBe(true);
    expect(machine.getState()).toBe('done');
  });

  it('resets state and context back to initial definition and notifies subscribers', () => {
    const machine = createPlayerMachine();
    const listener = vi.fn();
    machine.subscribe(listener);

    machine.send('LOAD', { videoId: 'lesson-3' });
    machine.send('FAIL');
    expect(machine.getState()).toBe('paused');
    expect(machine.getContext().retries).toBe(1);

    machine.reset();
    expect(machine.getState()).toBe('idle');
    expect(machine.getContext()).toEqual({
      videoId: null,
      retries: 0,
      maxRetries: 2,
    });
    expect(listener).toHaveBeenLastCalledWith({
      state: 'idle',
      context: {
        videoId: null,
        retries: 0,
        maxRetries: 2,
      },
    });
  });
});

describe('useStateMachine', () => {
  it('exposes reactive state and context updated by send and reset', () => {
    const { state, context, send, can, matches, reset } = useStateMachine<
      'idle' | 'active' | 'locked',
      'ACTIVATE' | 'INCREMENT' | 'LOCK',
      { step: number }
    >({
      initial: 'idle',
      context: { step: 0 },
      transitions: {
        idle: {
          ACTIVATE: {
            target: 'active',
            action: (ctx) => ({ step: ctx.step + 1 }),
          },
        },
        active: {
          INCREMENT: {
            target: 'active',
            guard: (ctx) => ctx.step < 3,
            action: (ctx) => ({ step: ctx.step + 1 }),
          },
          LOCK: {
            target: 'locked',
            guard: (ctx) => ctx.step >= 2,
          },
        },
      },
    });

    expect(state.value).toBe('idle');
    expect(context.value).toEqual({ step: 0 });
    expect(matches('idle')).toBe(true);
    expect(can('INCREMENT')).toBe(false);

    expect(send('ACTIVATE')).toBe(true);
    expect(state.value).toBe('active');
    expect(context.value).toEqual({ step: 1 });
    expect(can('LOCK')).toBe(false);

    expect(send('LOCK')).toBe(false);
    expect(state.value).toBe('active');

    expect(send('INCREMENT')).toBe(true);
    expect(context.value).toEqual({ step: 2 });
    expect(can('LOCK')).toBe(true);

    expect(send('LOCK')).toBe(true);
    expect(state.value).toBe('locked');

    reset();
    expect(state.value).toBe('idle');
    expect(context.value).toEqual({ step: 0 });
  });
});
