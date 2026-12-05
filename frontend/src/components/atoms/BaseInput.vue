<script setup lang="ts">
import { computed, useId, watch } from 'vue';
import { useStateMachine } from '@/machines/create-state-machine';

export type InputType = 'text' | 'email' | 'password' | 'search';
type InputState = 'idle' | 'focused' | 'error' | 'disabled';
type InputEvent = 'FOCUS' | 'BLUR' | 'ERROR_ON' | 'ERROR_OFF' | 'DISABLE' | 'ENABLE';

interface InputContext {
  focused: boolean;
  hasError: boolean;
}

export interface BaseInputProps {
  modelValue: string;
  label?: string | undefined;
  placeholder?: string | undefined;
  type?: InputType | undefined;
  error?: string | null | undefined;
  disabled?: boolean | undefined;
  id?: string | undefined;
}

const props = withDefaults(defineProps<BaseInputProps>(), {
  label: undefined,
  placeholder: undefined,
  type: 'text',
  error: null,
  disabled: false,
  id: undefined,
});

const emit = defineEmits<{
  'update:modelValue': [value: string];
  focus: [event: FocusEvent];
  blur: [event: FocusEvent];
}>();

const generatedId = useId();
const inputId = computed(() => props.id ?? generatedId);
const errorId = computed(() => `${inputId.value}-error`);
const hasErrorProp = computed(() => Boolean(props.error));

const initialState: InputState = props.disabled
  ? 'disabled'
  : hasErrorProp.value
    ? 'error'
    : 'idle';

const machine = useStateMachine<InputState, InputEvent, InputContext>({
  initial: initialState,
  context: {
    focused: false,
    hasError: hasErrorProp.value,
  },
  transitions: {
    idle: {
      FOCUS: {
        target: 'focused',
        action: (ctx) => ({ ...ctx, focused: true }),
      },
      ERROR_ON: {
        target: 'error',
        action: (ctx) => ({ ...ctx, hasError: true }),
      },
      DISABLE: {
        target: 'disabled',
        action: (ctx) => ({ ...ctx, focused: false }),
      },
    },
    focused: {
      BLUR: [
        {
          target: 'error',
          guard: (ctx) => ctx.hasError,
          action: (ctx) => ({ ...ctx, focused: false }),
        },
        {
          target: 'idle',
          action: (ctx) => ({ ...ctx, focused: false }),
        },
      ],
      ERROR_ON: {
        target: 'error',
        action: (ctx) => ({ ...ctx, hasError: true }),
      },
      ERROR_OFF: {
        target: 'focused',
        action: (ctx) => ({ ...ctx, hasError: false }),
      },
      DISABLE: {
        target: 'disabled',
        action: (ctx) => ({ ...ctx, focused: false }),
      },
    },
    error: {
      FOCUS: {
        target: 'focused',
        action: (ctx) => ({ ...ctx, focused: true }),
      },
      ERROR_OFF: [
        {
          target: 'focused',
          guard: (ctx) => ctx.focused,
          action: (ctx) => ({ ...ctx, hasError: false }),
        },
        {
          target: 'idle',
          action: (ctx) => ({ ...ctx, hasError: false }),
        },
      ],
      DISABLE: {
        target: 'disabled',
        action: (ctx) => ({ ...ctx, focused: false }),
      },
    },
    disabled: {
      ERROR_ON: {
        target: 'disabled',
        action: (ctx) => ({ ...ctx, hasError: true }),
      },
      ERROR_OFF: {
        target: 'disabled',
        action: (ctx) => ({ ...ctx, hasError: false }),
      },
      ENABLE: [
        {
          target: 'error',
          guard: (ctx) => ctx.hasError,
        },
        {
          target: 'idle',
        },
      ],
    },
  },
});

watch(
  () => props.disabled,
  (isDisabled) => {
    machine.send(isDisabled ? 'DISABLE' : 'ENABLE');
  },
);

watch(hasErrorProp, (nextHasError) => {
  machine.send(nextHasError ? 'ERROR_ON' : 'ERROR_OFF');
});

const isFocused = computed(() => machine.state.value === 'focused');
const hasError = computed(
  () => machine.state.value === 'error' || machine.context.value.hasError,
);
const isDisabled = computed(() => machine.state.value === 'disabled');

function handleInput(event: Event): void {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    emit('update:modelValue', target.value);
  }
}

function handleFocus(event: FocusEvent): void {
  if (!isDisabled.value) {
    machine.send('FOCUS');
  }
  emit('focus', event);
}

function handleBlur(event: FocusEvent): void {
  machine.send('BLUR');
  emit('blur', event);
}
</script>

<template>
  <div
    class="c-input"
    :class="{
      'is-focused': isFocused,
      'has-error': hasError,
      'is-disabled': isDisabled,
    }"
  >
    <label v-if="label" :for="inputId" class="c-input__label">
      {{ label }}
    </label>
    <div class="c-input__box">
      <input
        :id="inputId"
        class="c-input__control"
        :type="type"
        :value="modelValue"
        :placeholder="placeholder"
        :disabled="isDisabled"
        :aria-invalid="hasError ? 'true' : undefined"
        :aria-describedby="hasError && error ? errorId : undefined"
        @input="handleInput"
        @focus="handleFocus"
        @blur="handleBlur"
      />
    </div>
    <p v-if="error" :id="errorId" class="c-input__error" role="alert">
      {{ error }}
    </p>
  </div>
</template>

<style scoped>
.c-input {
  --input-bg: var(--surface-muted);
  --input-fg: var(--text-primary);
  --input-border: transparent;
  --input-radius: var(--radius-control);
  --input-pad: var(--space-control);
  --input-gap: var(--space-compact);
  --input-opacity: 1;

  display: flex;
  flex-direction: column;
  gap: var(--input-gap);
  color: var(--input-fg);
  opacity: var(--input-opacity);
  transition: opacity var(--duration-ui) var(--ease-out-quart);
}

.c-input__label {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  line-height: var(--p-line-height-snug);
  color: var(--text-secondary);
}

.c-input__box {
  display: flex;
  align-items: center;
  background-color: var(--input-bg);
  border: var(--border-width-track) solid var(--input-border);
  border-radius: var(--input-radius);
  padding: var(--input-pad);
  transition:
    border-color var(--duration-ui) var(--ease-out-quart),
    background-color var(--duration-ui) var(--ease-out-quart);
}

.c-input__control {
  flex: 1;
  min-width: 0;
  border: 0;
  padding: 0;
  background: transparent;
  color: inherit;
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  line-height: var(--p-line-height-snug);
  outline: none;
}

.c-input__control::placeholder {
  color: var(--text-secondary);
}

.c-input__control:focus-visible {
  outline: none;
}

.c-input__error {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  line-height: var(--p-line-height-snug);
  color: var(--status-danger);
}

.c-input.is-focused {
  --input-border: var(--accent-primary);
}

.c-input.has-error {
  --input-border: var(--status-danger);
}

.c-input.is-disabled {
  --input-opacity: 0.55;
}

.c-input.is-disabled .c-input__control {
  cursor: not-allowed;
}
</style>
