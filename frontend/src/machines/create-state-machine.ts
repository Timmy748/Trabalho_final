import { computed, customRef, type ComputedRef, type Ref } from 'vue';

export type TransitionGuard<TContext, TPayload = unknown> = (
  context: TContext,
  payload?: TPayload,
) => boolean;

export type TransitionAction<TContext, TPayload = unknown> =
  | ((context: TContext, payload?: TPayload) => TContext)
  | ((context: TContext, payload?: TPayload) => void);

export interface TransitionConfig<
  TState extends string,
  TContext = undefined,
  TPayload = unknown,
> {
  target: TState;
  guard?: TransitionGuard<TContext, TPayload> | undefined;
  action?: TransitionAction<TContext, TPayload> | undefined;
}

export type TransitionRule<
  TState extends string,
  TContext = undefined,
  TPayload = unknown,
> =
  | TState
  | TransitionConfig<TState, TContext, TPayload>
  | readonly TransitionConfig<TState, TContext, TPayload>[];

export type StateTransitions<
  TState extends string,
  TEvent extends string,
  TContext = undefined,
  TPayload = unknown,
> = Partial<Record<TEvent, TransitionRule<TState, TContext, TPayload>>>;

export type TransitionTable<
  TState extends string,
  TEvent extends string,
  TContext = undefined,
  TPayload = unknown,
> = Partial<Record<TState, StateTransitions<TState, TEvent, TContext, TPayload>>>;

export interface StateMachineDefinition<
  TState extends string,
  TEvent extends string,
  TContext = undefined,
  TPayload = unknown,
> {
  initial: TState;
  context: TContext;
  transitions: TransitionTable<TState, TEvent, TContext, TPayload>;
}

export interface StateSnapshot<TState extends string, TContext = undefined> {
  state: TState;
  context: TContext;
}

export interface StateMachine<
  TState extends string,
  TEvent extends string,
  TContext = undefined,
  TPayload = unknown,
> {
  readonly initial: TState;
  getState: () => TState;
  getContext: () => TContext;
  send: (event: TEvent, payload?: TPayload) => boolean;
  can: (event: TEvent, payload?: TPayload) => boolean;
  matches: (...states: readonly TState[]) => boolean;
  reset: () => void;
  subscribe: (listener: (snapshot: StateSnapshot<TState, TContext>) => void) => () => void;
}

export interface ReactiveStateMachine<
  TState extends string,
  TEvent extends string,
  TContext = undefined,
  TPayload = unknown,
> {
  state: ComputedRef<TState>;
  context: ComputedRef<TContext>;
  send: (event: TEvent, payload?: TPayload) => boolean;
  can: (event: TEvent, payload?: TPayload) => boolean;
  matches: (...states: readonly TState[]) => boolean;
  reset: () => void;
}

function normalizeCandidates<TState extends string, TContext, TPayload>(
  rule: TransitionRule<TState, TContext, TPayload>,
): readonly TransitionConfig<TState, TContext, TPayload>[] {
  if (typeof rule === 'string') {
    return [{ target: rule }];
  }
  if ('target' in rule) {
    return [rule];
  }
  return rule;
}

export function createStateMachine<
  TState extends string,
  TEvent extends string,
  TContext = undefined,
  TPayload = unknown,
>(
  definition: StateMachineDefinition<TState, TEvent, TContext, TPayload>,
): StateMachine<TState, TEvent, TContext, TPayload> {
  let currentState: TState = definition.initial;
  let currentContext: TContext = definition.context;
  const listeners = new Set<(snapshot: StateSnapshot<TState, TContext>) => void>();

  const notify = (): void => {
    const snapshot: StateSnapshot<TState, TContext> = {
      state: currentState,
      context: currentContext,
    };
    for (const listener of listeners) {
      listener(snapshot);
    }
  };

  const findMatchingTransition = (
    event: TEvent,
    payload?: TPayload,
  ): TransitionConfig<TState, TContext, TPayload> | undefined => {
    const stateTransitions = definition.transitions[currentState];
    if (!stateTransitions) {
      return undefined;
    }
    const rule = stateTransitions[event];
    if (rule === undefined) {
      return undefined;
    }
    const candidates = normalizeCandidates(rule);
    for (const candidate of candidates) {
      if (!candidate.guard || candidate.guard(currentContext, payload)) {
        return candidate;
      }
    }
    return undefined;
  };

  const send = (event: TEvent, payload?: TPayload): boolean => {
    const matched = findMatchingTransition(event, payload);
    if (!matched) {
      return false;
    }
    if (matched.action) {
      const nextContext = matched.action(currentContext, payload);
      if (nextContext !== undefined) {
        currentContext = nextContext;
      }
    }
    currentState = matched.target;
    notify();
    return true;
  };

  const can = (event: TEvent, payload?: TPayload): boolean => {
    return findMatchingTransition(event, payload) !== undefined;
  };

  const matches = (...states: readonly TState[]): boolean => {
    return states.includes(currentState);
  };

  const reset = (): void => {
    currentState = definition.initial;
    currentContext = definition.context;
    notify();
  };

  const subscribe = (
    listener: (snapshot: StateSnapshot<TState, TContext>) => void,
  ): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    initial: definition.initial,
    getState: () => currentState,
    getContext: () => currentContext,
    send,
    can,
    matches,
    reset,
    subscribe,
  };
}

function createShallowBoxRef<T>(initialValue: T): Ref<T> {
  let current = initialValue;
  return customRef<T>((track, trigger) => ({
    get: () => {
      track();
      return current;
    },
    set: (next: T) => {
      current = next;
      trigger();
    },
  }));
}

export function useStateMachine<
  TState extends string,
  TEvent extends string,
  TContext = undefined,
  TPayload = unknown,
>(
  definition: StateMachineDefinition<TState, TEvent, TContext, TPayload>,
): ReactiveStateMachine<TState, TEvent, TContext, TPayload> {
  const machine = createStateMachine(definition);
  const stateRef = createShallowBoxRef<TState>(machine.getState());
  const contextRef = createShallowBoxRef<TContext>(machine.getContext());

  machine.subscribe((snapshot) => {
    stateRef.value = snapshot.state;
    contextRef.value = snapshot.context;
  });

  return {
    state: computed<TState>(() => stateRef.value),
    context: computed<TContext>(() => contextRef.value),
    send: machine.send,
    can: machine.can,
    matches: machine.matches,
    reset: machine.reset,
  };
}
