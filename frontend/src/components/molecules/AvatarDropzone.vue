<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ImagePlus } from 'kubai-icons-vue/line';
import { useStateMachine, type TransitionConfig } from '@/machines/create-state-machine';

export interface AvatarDropzoneProps {
  previewUrl?: string | null | undefined;
  loading?: boolean | undefined;
  errorMessage?: string | null | undefined;
  maxSizeBytes?: number | undefined;
  label?: string | undefined;
  promptText?: string | undefined;
}

type DropzoneState = 'idle' | 'dragging' | 'preview' | 'error';
type DropzoneEvent =
  | 'DRAG_ENTER'
  | 'DRAG_LEAVE'
  | 'SELECT_VALID'
  | 'SELECT_INVALID'
  | 'SYNC_PROPS'
  | 'CLEAR';

interface DropzoneContext {
  previewUrl: string | null;
  errorMessage: string | null;
  fileName: string | null;
}

interface DropzonePayload {
  previewUrl?: string | null | undefined;
  errorMessage?: string | null | undefined;
  fileName?: string | null | undefined;
}

const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const DEFAULT_MAX_SIZE_BYTES = 2 * 1024 * 1024;
const DEFAULT_PROMPT_TEXT = 'Arraste ou selecione sua foto de perfil';
const DEFAULT_ARIA_LABEL = 'Selecionar foto de perfil';

const props = withDefaults(defineProps<AvatarDropzoneProps>(), {
  previewUrl: null,
  loading: false,
  errorMessage: null,
  maxSizeBytes: DEFAULT_MAX_SIZE_BYTES,
  label: undefined,
  promptText: DEFAULT_PROMPT_TEXT,
});

const emit = defineEmits<{
  fileSelected: [file: File];
  dataUrlReady: [dataUrl: string];
}>();

const fileInputRef = ref<HTMLInputElement | null>(null);

const initialState: DropzoneState = props.errorMessage
  ? 'error'
  : props.previewUrl
    ? 'preview'
    : 'idle';

const syncTransitions: readonly TransitionConfig<DropzoneState, DropzoneContext, DropzonePayload>[] = [
  {
    target: 'error',
    guard: (_ctx, payload) => Boolean(payload?.errorMessage),
    action: (ctx, payload) => ({
      ...ctx,
      errorMessage: payload?.errorMessage ?? null,
    }),
  },
  {
    target: 'preview',
    guard: (_ctx, payload) => Boolean(payload?.previewUrl),
    action: (ctx, payload) => ({
      ...ctx,
      previewUrl: payload?.previewUrl ?? null,
      errorMessage: null,
    }),
  },
  {
    target: 'idle',
    action: () => ({
      previewUrl: null,
      errorMessage: null,
      fileName: null,
    }),
  },
];

const validSelectTransition: TransitionConfig<DropzoneState, DropzoneContext, DropzonePayload> = {
  target: 'preview',
  action: (ctx, payload) => ({
    previewUrl: payload?.previewUrl !== undefined ? payload.previewUrl : ctx.previewUrl,
    errorMessage: null,
    fileName: payload?.fileName !== undefined ? payload.fileName : ctx.fileName,
  }),
};

const invalidSelectTransition: TransitionConfig<DropzoneState, DropzoneContext, DropzonePayload> = {
  target: 'error',
  action: (ctx, payload) => ({
    ...ctx,
    errorMessage: payload?.errorMessage ?? 'Arquivo inválido.',
  }),
};

const machine = useStateMachine<DropzoneState, DropzoneEvent, DropzoneContext, DropzonePayload>({
  initial: initialState,
  context: {
    previewUrl: props.previewUrl ?? null,
    errorMessage: props.errorMessage ?? null,
    fileName: null,
  },
  transitions: {
    idle: {
      DRAG_ENTER: 'dragging',
      SELECT_VALID: validSelectTransition,
      SELECT_INVALID: invalidSelectTransition,
      SYNC_PROPS: syncTransitions,
    },
    dragging: {
      DRAG_LEAVE: [
        {
          target: 'error',
          guard: (ctx) => Boolean(ctx.errorMessage),
        },
        {
          target: 'preview',
          guard: (ctx) => Boolean(ctx.previewUrl),
        },
        {
          target: 'idle',
        },
      ],
      SELECT_VALID: validSelectTransition,
      SELECT_INVALID: invalidSelectTransition,
      SYNC_PROPS: syncTransitions,
    },
    preview: {
      DRAG_ENTER: 'dragging',
      SELECT_VALID: validSelectTransition,
      SELECT_INVALID: invalidSelectTransition,
      SYNC_PROPS: syncTransitions,
      CLEAR: {
        target: 'idle',
        action: () => ({
          previewUrl: null,
          errorMessage: null,
          fileName: null,
        }),
      },
    },
    error: {
      DRAG_ENTER: 'dragging',
      SELECT_VALID: validSelectTransition,
      SELECT_INVALID: invalidSelectTransition,
      SYNC_PROPS: syncTransitions,
      CLEAR: {
        target: 'idle',
        action: () => ({
          previewUrl: null,
          errorMessage: null,
          fileName: null,
        }),
      },
    },
  },
});

watch(
  () => [props.previewUrl, props.errorMessage] as const,
  ([nextPreview, nextError]) => {
    machine.send('SYNC_PROPS', {
      previewUrl: nextPreview ?? null,
      errorMessage: nextError ?? null,
    });
  },
);

const currentPreviewUrl = computed(() => machine.context.value.previewUrl);
const currentErrorMessage = computed(() => machine.context.value.errorMessage);

const rootClasses = computed(() => ({
  'is-idle': machine.state.value === 'idle',
  'is-dragging': machine.state.value === 'dragging',
  'has-preview': machine.state.value === 'preview',
  'has-error': machine.state.value === 'error',
  'is-loading': props.loading,
}));

const isDefaultPrompt = computed(() => props.promptText === DEFAULT_PROMPT_TEXT);

const dropzoneAriaLabel = computed(() => props.label ?? DEFAULT_ARIA_LABEL);

const previewAlt = computed(() =>
  props.label ? `Pré-visualização: ${props.label}` : 'Pré-visualização da foto de perfil',
);

const captionText = computed(() => {
  if (props.loading) {
    return isDefaultPrompt.value ? 'Enviando foto de perfil...' : 'Enviando imagem...';
  }
  if (machine.state.value === 'dragging') {
    return 'Solte a imagem para enviar';
  }
  if (machine.state.value === 'preview') {
    return isDefaultPrompt.value
      ? 'Clique ou arraste para substituir sua foto de perfil'
      : 'Clique ou arraste para substituir a imagem';
  }
  return props.promptText;
});

function validateFile(file: File): string | null {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return 'Formato inválido. Selecione uma imagem PNG, JPEG ou WEBP.';
  }
  if (file.size > props.maxSizeBytes) {
    return 'Imagem muito grande. O tamanho máximo permitido é 2 MB.';
  }
  return null;
}

function processFile(file: File): void {
  const validationError = validateFile(file);
  if (validationError) {
    machine.send('SELECT_INVALID', { errorMessage: validationError });
    return;
  }

  machine.send('SELECT_VALID', { fileName: file.name });
  emit('fileSelected', file);

  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result === 'string') {
      machine.send('SELECT_VALID', {
        previewUrl: reader.result,
        fileName: file.name,
      });
      emit('dataUrlReady', reader.result);
    }
  };
  reader.onerror = () => {
    machine.send('SELECT_INVALID', {
      errorMessage: 'Não foi possível ler o arquivo selecionado.',
    });
  };
  reader.readAsDataURL(file);
}

function openFilePicker(): void {
  if (props.loading) {
    return;
  }
  fileInputRef.value?.click();
}

function onFileInputChange(event: Event): void {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) {
    return;
  }
  const file = input.files?.[0];
  if (file) {
    processFile(file);
  }
  input.value = '';
}

function onDragEnter(): void {
  if (props.loading) {
    return;
  }
  machine.send('DRAG_ENTER');
}

function onDragOver(event: DragEvent): void {
  if (props.loading) {
    return;
  }
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'copy';
  }
  machine.send('DRAG_ENTER');
}

function onDragLeave(event: DragEvent): void {
  const currentTarget = event.currentTarget;
  const related = event.relatedTarget;
  if (currentTarget instanceof Node && related instanceof Node && currentTarget.contains(related)) {
    return;
  }
  machine.send('DRAG_LEAVE');
}

function onDrop(event: DragEvent): void {
  if (props.loading) {
    return;
  }
  machine.send('DRAG_LEAVE');
  const file = event.dataTransfer?.files[0];
  if (file) {
    processFile(file);
  }
}
</script>

<template>
  <div class="c-avatar-dropzone-field">
    <span v-if="props.label" class="c-avatar-dropzone__label">
      {{ props.label }}
    </span>

    <div
      class="c-avatar-dropzone"
      :class="rootClasses"
      role="button"
      tabindex="0"
      :aria-busy="loading || undefined"
      :aria-label="dropzoneAriaLabel"
      data-kubai-trigger
      @click="openFilePicker"
      @keydown.enter.prevent="openFilePicker"
      @keydown.space.prevent="openFilePicker"
      @dragenter.prevent="onDragEnter"
      @dragover.prevent="onDragOver"
      @dragleave.prevent="onDragLeave"
      @drop.prevent="onDrop"
    >
      <input
        ref="fileInputRef"
        type="file"
        class="c-avatar-dropzone__input"
        accept="image/png,image/jpeg,image/webp"
        tabindex="-1"
        aria-hidden="true"
        @click.stop
        @change="onFileInputChange"
      />

      <div v-if="machine.state.value === 'preview' && currentPreviewUrl" class="c-avatar-dropzone__preview-wrap">
        <img
          :src="currentPreviewUrl"
          :alt="previewAlt"
          class="c-avatar-dropzone__preview"
        />
      </div>
      <div v-else class="c-avatar-dropzone__halo">
        <ImagePlus :size="48" color="var(--accent-primary)" variant="fill" trigger="parent" />
      </div>

      <p class="c-avatar-dropzone__caption">{{ captionText }}</p>

      <p v-if="machine.state.value === 'error' && currentErrorMessage" class="c-avatar-dropzone__error" role="alert">
        {{ currentErrorMessage }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.c-avatar-dropzone-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-compact);
  width: 100%;
}

.c-avatar-dropzone__label {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  line-height: var(--p-line-height-snug);
  color: var(--text-secondary);
}

.c-avatar-dropzone {
  --dropzone-bg: var(--surface-muted);
  --dropzone-border: var(--border-contrast);

  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-control);
  min-height: 320px;
  padding: var(--space-feature);
  border: 1px solid var(--dropzone-border);
  border-radius: var(--radius-card);
  background-color: var(--dropzone-bg);
  color: var(--text-primary);
  cursor: pointer;
  transition:
    background-color var(--duration-ui) var(--ease-out-quart),
    border-color var(--duration-ui) var(--ease-out-quart),
    transform var(--duration-micro) var(--ease-out-expo);
}

.c-avatar-dropzone:hover:not(.is-loading) {
  --dropzone-bg: var(--surface-strong);
}

.c-avatar-dropzone.is-dragging {
  --dropzone-bg: var(--accent-soft);
  --dropzone-border: var(--accent-primary);
  border-style: dashed;
  border-width: 2px;
}

.c-avatar-dropzone.has-error {
  --dropzone-border: var(--status-danger);
}

.c-avatar-dropzone.is-loading {
  cursor: progress;
  opacity: 0.75;
}

.c-avatar-dropzone__input {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.c-avatar-dropzone__halo {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 108px;
  height: 108px;
  border-radius: var(--radius-control);
  background-color: var(--accent-soft);
  flex-shrink: 0;
  transition: transform var(--duration-ui) var(--ease-out-expo);
}

.c-avatar-dropzone:hover .c-avatar-dropzone__halo,
.c-avatar-dropzone.is-dragging .c-avatar-dropzone__halo {
  transform: scale(1.04);
}

.c-avatar-dropzone__preview-wrap {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 108px;
  height: 108px;
  border-radius: var(--radius-control);
  overflow: hidden;
  background-color: var(--surface-canvas);
  border: 2px solid var(--accent-primary);
  flex-shrink: 0;
}

.c-avatar-dropzone__preview {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.c-avatar-dropzone__caption {
  font-family: var(--font-sans);
  font-size: var(--text-size-lead);
  font-weight: 500;
  line-height: var(--p-line-height-snug);
  text-align: center;
  color: var(--text-primary);
}

.c-avatar-dropzone__error {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  line-height: var(--p-line-height-snug);
  text-align: center;
  color: var(--status-danger);
}
</style>
