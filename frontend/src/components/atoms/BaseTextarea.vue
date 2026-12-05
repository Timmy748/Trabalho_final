<script setup lang="ts">
import { computed, useId, watch } from 'vue';
import { useStateMachine } from '@/machines/create-state-machine';

type TextareaState = 'idle' | 'focused' | 'error' | 'disabled';
type TextareaEvent = 'FOCUS' | 'BLUR' | 'ERROR_ON' | 'ERROR_OFF' | 'DISABLE' | 'ENABLE';

interface TextareaContext {
  focused: boolean;
  hasError: boolean;
}

export interface BaseTextareaProps {
  modelValue: string;
  label?: string | undefined;
  placeholder?: string | undefined;
  error?: string | null | undefined;
  disabled?: boolean | undefined;
  rows?: number | undefined;
  id?: string | undefined;
}

const props = withDefaults(defineProps<BaseTextareaProps>(), {
  label: undefined,
  placeholder: undefined,
  error: null,
  disabled: false,
  rows: 4,
  id: undefined,
});

const emit = defineEmits<{
  'update:modelValue': [value: string];
  focus: [event: FocusEvent];
  blur: [event: FocusEvent];
}>();

const generatedId = useId();
const textareaId = computed(() => props.id ?? generatedId);
const errorId = computed(() => `${textareaId.value}-error`);
const hasErrorProp = computed(() => Boolean(props.error));

const initialState: TextareaState = props.disabled
  ? 'disabled'
  : hasErrorProp.value
    ? 'error'
    : 'idle';

const machine = useStateMachine<TextareaState, TextareaEvent, TextareaContext>({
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
  if (target instanceof HTMLTextAreaElement) {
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
    class="c-textarea"
    :class="{
      'is-focused': isFocused,
      'has-error': hasError,
      'is-disabled': isDisabled,
    }"
  >
    <label v-if="label" :for="textareaId" class="c-textarea__label">
      {{ label }}
    </label>
    <div class="c-textarea__box">
      <textarea
        :id="textareaId"
        class="c-textarea__control"
        :value="modelValue"
        :placeholder="placeholder"
        :disabled="isDisabled"
        :rows="rows"
        :aria-invalid="hasError ? 'true' : undefined"
        :aria-describedby="hasError && error ? errorId : undefined"
        @input="handleInput"
        @focus="handleFocus"
        @blur="handleBlur"
      />
    </div>
    <p v-if="error" :id="errorId" class="c-textarea__error" role="alert">
      {{ error }}
    </p>
  </div>
</template>

<style scoped>
.c-textarea {
  --textarea-bg: var(--surface-muted);
  --textarea-fg: var(--text-primary);
  --textarea-border: transparent;
  --textarea-radius: var(--radius-card);
  --textarea-pad: var(--space-control);
  --textarea-gap: var(--space-compact);
  --textarea-opacity: 1;

  display: flex;
  flex-direction: column;
  gap: var(--textarea-gap);
  color: var(--textarea-fg);
  opacity: var(--textarea-opacity);
  transition: opacity var(--duration-ui) var(--ease-out-quart);
}

.c-textarea__label {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  line-height: var(--p-line-height-snug);
  color: var(--text-secondary);
}

.c-textarea__box {
  display: flex;
  align-items: stretch;
  background-color: var(--textarea-bg);
  border: var(--border-width-track) solid var(--textarea-border);
  border-radius: var(--textarea-radius);
  padding: var(--textarea-pad);
  transition:
    border-color var(--duration-ui) var(--ease-out-quart),
    background-color var(--duration-ui) var(--ease-out-quart);
}

.c-textarea__control {
  flex: 1;
  min-width: 0;
  border: 0;
  padding: 0;
  resize: vertical;
  background: transparent;
  color: inherit;
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  line-height: var(--p-line-height-normal);
  outline: none;
}

.c-textarea__control::placeholder {
  color: var(--text-secondary);
}

.c-textarea__control:focus-visible {
  outline: none;
}

.c-textarea__error {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  line-height: var(--p-line-height-snug);
  color: var(--status-danger);
}

.c-textarea.is-focused {
  --textarea-border: var(--accent-primary);
}

.c-textarea.has-error {
  --textarea-border: var(--status-danger);
}

.c-textarea.is-disabled {
  --textarea-opacity: 0.55;
}

.c-textarea.is-disabled .c-textarea__control {
  cursor: not-allowed;
}
</style>
