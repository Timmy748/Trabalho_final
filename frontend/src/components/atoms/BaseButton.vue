<script setup lang="ts">
import { computed, useSlots, watch } from 'vue';
import { useStateMachine, type TransitionConfig } from '@/machines/create-state-machine';

export type ButtonVariant = 'primary' | 'secondary' | 'invert' | 'ghost' | 'tertiary' | 'surface';
export type ButtonType = 'button' | 'submit' | 'reset';
export type ButtonIconPosition = 'left' | 'right';

export interface BaseButtonProps {
  label?: string | undefined;
  variant?: ButtonVariant | undefined;
  type?: ButtonType | undefined;
  disabled?: boolean | undefined;
  loading?: boolean | undefined;
  iconPosition?: ButtonIconPosition | undefined;
  pressed?: boolean | undefined;
}

type ButtonState = 'idle' | 'hover' | 'pressed' | 'loading' | 'disabled';
type ButtonEvent =
  | 'POINTER_ENTER'
  | 'POINTER_LEAVE'
  | 'POINTER_DOWN'
  | 'POINTER_UP'
  | 'POINTER_CANCEL'
  | 'KEY_DOWN'
  | 'KEY_UP'
  | 'BLUR'
  | 'ACTIVATE'
  | 'SYNC_PROPS';

interface ButtonContext {
  disabled: boolean;
  loading: boolean;
  pressed: boolean;
  hovered: boolean;
}

interface SyncPayload {
  disabled: boolean;
  loading: boolean;
  pressed: boolean;
}

const props = withDefaults(defineProps<BaseButtonProps>(), {
  label: undefined,
  variant: 'primary',
  type: 'button',
  disabled: false,
  loading: false,
  iconPosition: 'right',
  pressed: undefined,
});

const emit = defineEmits<{
  click: [event: MouseEvent];
}>();

defineSlots<{
  default?: () => unknown;
  icon?: () => unknown;
}>();

const slots = useSlots();

const syncTransitions: readonly TransitionConfig<ButtonState, ButtonContext, SyncPayload>[] = [
  {
    target: 'disabled',
    guard: (_ctx, payload) => Boolean(payload?.disabled),
    action: (ctx, payload) => ({
      ...ctx,
      disabled: true,
      loading: Boolean(payload?.loading),
      pressed: Boolean(payload?.pressed),
    }),
  },
  {
    target: 'loading',
    guard: (_ctx, payload) => Boolean(payload?.loading),
    action: (ctx, payload) => ({
      ...ctx,
      disabled: false,
      loading: true,
      pressed: Boolean(payload?.pressed),
    }),
  },
  {
    target: 'pressed',
    guard: (_ctx, payload) => Boolean(payload?.pressed),
    action: (ctx) => ({
      ...ctx,
      disabled: false,
      loading: false,
      pressed: true,
    }),
  },
  {
    target: 'hover',
    guard: (ctx) => ctx.hovered,
    action: (ctx) => ({
      ...ctx,
      disabled: false,
      loading: false,
      pressed: false,
    }),
  },
  {
    target: 'idle',
    action: (ctx) => ({
      ...ctx,
      disabled: false,
      loading: false,
      pressed: false,
    }),
  },
];

const releaseTransitions: readonly TransitionConfig<ButtonState, ButtonContext, SyncPayload>[] = [
  {
    target: 'pressed',
    guard: (ctx) => ctx.pressed,
  },
  {
    target: 'hover',
    guard: (ctx) => ctx.hovered,
  },
  {
    target: 'idle',
  },
];

const initialState: ButtonState = props.disabled
  ? 'disabled'
  : props.loading
    ? 'loading'
    : props.pressed
      ? 'pressed'
      : 'idle';

const machine = useStateMachine<ButtonState, ButtonEvent, ButtonContext, SyncPayload>({
  initial: initialState,
  context: {
    disabled: props.disabled,
    loading: props.loading,
    pressed: Boolean(props.pressed),
    hovered: false,
  },
  transitions: {
    idle: {
      POINTER_ENTER: {
        target: 'hover',
        action: (ctx) => ({ ...ctx, hovered: true }),
      },
      POINTER_DOWN: 'pressed',
      KEY_DOWN: 'pressed',
      ACTIVATE: {
        target: 'idle',
        guard: (ctx) => !ctx.disabled && !ctx.loading,
      },
      SYNC_PROPS: syncTransitions,
    },
    hover: {
      POINTER_LEAVE: {
        target: 'idle',
        action: (ctx) => ({ ...ctx, hovered: false }),
      },
      POINTER_DOWN: 'pressed',
      KEY_DOWN: 'pressed',
      ACTIVATE: {
        target: 'hover',
        guard: (ctx) => !ctx.disabled && !ctx.loading,
      },
      SYNC_PROPS: syncTransitions,
    },
    pressed: {
      POINTER_ENTER: {
        target: 'pressed',
        action: (ctx) => ({ ...ctx, hovered: true }),
      },
      POINTER_LEAVE: [
        {
          target: 'pressed',
          guard: (ctx) => ctx.pressed,
          action: (ctx) => ({ ...ctx, hovered: false }),
        },
        {
          target: 'idle',
          action: (ctx) => ({ ...ctx, hovered: false }),
        },
      ],
      POINTER_UP: releaseTransitions,
      POINTER_CANCEL: releaseTransitions,
      KEY_UP: releaseTransitions,
      BLUR: releaseTransitions,
      ACTIVATE: [
        {
          target: 'pressed',
          guard: (ctx) => !ctx.disabled && !ctx.loading && ctx.pressed,
        },
        {
          target: 'hover',
          guard: (ctx) => !ctx.disabled && !ctx.loading && ctx.hovered,
        },
        {
          target: 'idle',
          guard: (ctx) => !ctx.disabled && !ctx.loading,
        },
      ],
      SYNC_PROPS: syncTransitions,
    },
    loading: {
      POINTER_ENTER: {
        target: 'loading',
        action: (ctx) => ({ ...ctx, hovered: true }),
      },
      POINTER_LEAVE: {
        target: 'loading',
        action: (ctx) => ({ ...ctx, hovered: false }),
      },
      SYNC_PROPS: syncTransitions,
    },
    disabled: {
      POINTER_ENTER: {
        target: 'disabled',
        action: (ctx) => ({ ...ctx, hovered: true }),
      },
      POINTER_LEAVE: {
        target: 'disabled',
        action: (ctx) => ({ ...ctx, hovered: false }),
      },
      SYNC_PROPS: syncTransitions,
    },
  },
});

watch(
  () => [props.disabled, props.loading, Boolean(props.pressed)] as const,
  ([disabled, loading, pressed]) => {
    machine.send('SYNC_PROPS', { disabled, loading, pressed });
  },
);

const isDisabled = computed(() => machine.state.value === 'disabled');
const isLoading = computed(() => machine.state.value === 'loading');
const isPressed = computed(() => machine.state.value === 'pressed');
const isHover = computed(() => machine.state.value === 'hover');

const hasIcon = (): boolean => Boolean(slots.icon);
const hasLabel = (): boolean => Boolean(props.label && props.label.length > 0) || Boolean(slots.default);

function handlePointerEnter(): void {
  machine.send('POINTER_ENTER');
}

function handlePointerLeave(): void {
  machine.send('POINTER_LEAVE');
}

function handlePointerDown(event: PointerEvent): void {
  if (event.pointerType === 'mouse' && event.button !== 0) {
    return;
  }
  machine.send('POINTER_DOWN');
}

function handlePointerUp(): void {
  machine.send('POINTER_UP');
}

function handlePointerCancel(): void {
  machine.send('POINTER_CANCEL');
}

function handleKeyDown(event: KeyboardEvent): void {
  if (event.key === ' ' || event.key === 'Enter') {
    machine.send('KEY_DOWN');
  }
}

function handleKeyUp(event: KeyboardEvent): void {
  if (event.key === ' ' || event.key === 'Enter') {
    machine.send('KEY_UP');
  }
}

function handleBlur(): void {
  machine.send('BLUR');
}

function handleClick(event: MouseEvent): void {
  if (!machine.send('ACTIVATE')) {
    event.preventDefault();
    return;
  }
  emit('click', event);
}
</script>

<template>
  <button
    :type="props.type"
    class="c-button"
    data-kubai-trigger
    :class="[
      `is-${props.variant}`,
      {
        'is-hover': isHover,
        'is-pressed': isPressed,
        'is-loading': isLoading,
        'is-disabled': isDisabled,
        'has-icon': hasIcon(),
        'has-icon-left': hasIcon() && props.iconPosition === 'left',
        'has-icon-right': hasIcon() && props.iconPosition === 'right',
        'has-label': hasLabel(),
      },
    ]"
    :disabled="isDisabled"
    :aria-disabled="isDisabled || isLoading ? 'true' : undefined"
    :aria-busy="isLoading ? 'true' : undefined"
    :aria-pressed="props.pressed ? 'true' : undefined"
    @pointerenter="handlePointerEnter"
    @pointerleave="handlePointerLeave"
    @pointerdown="handlePointerDown"
    @pointerup="handlePointerUp"
    @pointercancel="handlePointerCancel"
    @keydown="handleKeyDown"
    @keyup="handleKeyUp"
    @blur="handleBlur"
    @click="handleClick"
  >
    <span v-if="isLoading" class="c-button__spinner" aria-hidden="true" />
    <span v-else-if="hasIcon()" class="c-button__icon" aria-hidden="true">
      <slot name="icon" />
    </span>
    <span v-if="hasLabel()" class="c-button__label">
      <slot>{{ props.label }}</slot>
    </span>
  </button>
</template>

<style scoped>
.c-button {
  --btn-bg: var(--accent-primary);
  --btn-fg: var(--text-on-accent);
  --btn-border: transparent;
  --btn-py: var(--space-control);
  --btn-px: var(--space-card);
  --btn-gap: var(--space-compact);
  --btn-radius: var(--radius-control);
  --btn-scale: 1;

  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--btn-gap);
  padding: var(--btn-py) var(--btn-px);
  border: var(--border-width-subtle) solid var(--btn-border);
  border-radius: var(--btn-radius);
  background-color: var(--btn-bg);
  color: var(--btn-fg);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  font-weight: 500;
  line-height: var(--p-line-height-tight);
  white-space: nowrap;
  user-select: none;
  cursor: pointer;
  transform: scale(var(--btn-scale));
  transition:
    transform var(--duration-micro) var(--ease-out-expo),
    background-color var(--duration-micro) var(--ease-hover),
    color var(--duration-micro) var(--ease-hover),
    border-color var(--duration-micro) var(--ease-hover),
    opacity var(--duration-micro) var(--ease-hover);
}

.c-button:focus-visible {
  outline: var(--border-width-track) solid var(--accent-primary);
  outline-offset: var(--p-border-2);
}

.c-button.is-primary {
  --btn-bg: var(--accent-primary);
  --btn-fg: var(--text-on-accent);
}

.c-button.is-primary.is-hover,
.c-button.is-primary:not(.is-disabled):not(.is-loading):hover {
  --btn-bg: color-mix(in srgb, var(--accent-primary) 90%, var(--p-color-black));
}

.c-button.is-secondary {
  --btn-bg: var(--accent-soft);
  --btn-fg: var(--text-accent);
}

.c-button.is-secondary.is-hover,
.c-button.is-secondary:not(.is-disabled):not(.is-loading):hover {
  --btn-bg: color-mix(in srgb, var(--accent-soft) 88%, var(--accent-primary));
}

.c-button.is-invert {
  --btn-bg: var(--surface-inverse);
  --btn-fg: var(--text-on-accent);
}

.c-button.is-invert.is-hover,
.c-button.is-invert:not(.is-disabled):not(.is-loading):hover {
  --btn-bg: color-mix(in srgb, var(--surface-inverse) 88%, var(--p-color-white));
}

.c-button.is-ghost {
  --btn-bg: transparent;
  --btn-fg: var(--text-accent);
}

.c-button.is-ghost.is-hover,
.c-button.is-ghost:not(.is-disabled):not(.is-loading):hover {
  --btn-bg: color-mix(in srgb, var(--accent-soft) 50%, transparent);
}

.c-button.is-tertiary {
  --btn-bg: var(--surface-strong);
  --btn-fg: var(--text-primary);
}

.c-button.is-tertiary.is-hover,
.c-button.is-tertiary:not(.is-disabled):not(.is-loading):hover {
  --btn-bg: color-mix(in srgb, var(--surface-strong) 92%, var(--text-primary));
}

.c-button.is-surface {
  --btn-bg: var(--surface-muted);
  --btn-fg: var(--text-primary);
}

.c-button.is-surface.is-hover,
.c-button.is-surface:not(.is-disabled):not(.is-loading):hover {
  --btn-bg: var(--surface-strong);
}

.c-button.has-icon:not(.has-label) {
  --btn-px: var(--space-control);
}

.c-button.is-pressed {
  --btn-scale: 0.97;
}

.c-button.is-disabled {
  --btn-scale: 1;
  opacity: 0.5;
  cursor: not-allowed;
}

.c-button.is-loading {
  --btn-scale: 1;
  cursor: wait;
}

.c-button__label {
  order: 0;
  display: inline-flex;
  align-items: center;
}

.c-button__icon {
  order: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.c-button.has-icon-left .c-button__icon {
  order: -1;
}

.c-button.has-icon-right .c-button__icon {
  order: 1;
}

.c-button__spinner {
  order: 1;
  display: inline-block;
  width: 1em;
  height: 1em;
  flex-shrink: 0;
  border-radius: var(--radius-control);
  border: var(--border-width-track) solid currentColor;
  border-right-color: transparent;
  animation: c-button-spin 650ms linear infinite;
}

.c-button.has-icon-left .c-button__spinner {
  order: -1;
}

@keyframes c-button-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
</style>
