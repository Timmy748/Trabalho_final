<script setup lang="ts">
import { computed, useId, watch } from 'vue';
import { ChevronDown } from 'kubai-icons-vue/line';
import { useStateMachine } from '@/machines/create-state-machine';

export interface FaqAccordionItemProps {
  question: string;
  answer: string;
  defaultOpen?: boolean | undefined;
}

type FaqState = 'closed' | 'open';
type FaqEvent = 'TOGGLE' | 'OPEN' | 'CLOSE';

const props = withDefaults(defineProps<FaqAccordionItemProps>(), {
  defaultOpen: false,
});

const uid = useId();
const triggerId = `faq-trigger-${uid}`;
const panelId = `faq-panel-${uid}`;

const machine = useStateMachine<FaqState, FaqEvent>({
  initial: props.defaultOpen ? 'open' : 'closed',
  context: undefined,
  transitions: {
    closed: {
      TOGGLE: 'open',
      OPEN: 'open',
    },
    open: {
      TOGGLE: 'closed',
      CLOSE: 'closed',
    },
  },
});

watch(
  () => props.defaultOpen,
  (nextOpen) => {
    machine.send(nextOpen ? 'OPEN' : 'CLOSE');
  },
);

const isOpen = computed(() => machine.state.value === 'open');

const itemClasses = computed(() => [
  'c-faq-item',
  {
    'is-open': isOpen.value,
  },
]);

function handleToggle(): void {
  machine.send('TOGGLE');
}
</script>

<template>
  <article :class="itemClasses">
    <button
      :id="triggerId"
      type="button"
      class="c-faq-item__trigger"
      :aria-expanded="isOpen"
      :aria-controls="panelId"
      data-kubai-trigger
      @click="handleToggle"
    >
      <span class="c-faq-item__question">{{ props.question }}</span>
      <ChevronDown
        class="c-faq-item__chevron"
        :size="24"
        color="currentColor"
        variant="fill"
        trigger="parent"
        aria-hidden="true"
      />
    </button>

    <div
      :id="panelId"
      role="region"
      :aria-labelledby="triggerId"
      :aria-hidden="!isOpen"
      class="c-faq-item__panel"
    >
      <div class="c-faq-item__panel-inner">
        <p class="c-faq-item__answer">
          {{ props.answer }}
        </p>
      </div>
    </div>
  </article>
</template>

<style scoped>
.c-faq-item {
  --faq-bg: var(--surface-canvas);
  --faq-fg: var(--text-primary);
  --faq-answer-fg: var(--text-primary);
  --faq-padding: var(--space-control);
  --faq-radius: var(--radius-chip);

  display: flex;
  flex-direction: column;
  padding: var(--faq-padding);
  border-radius: var(--faq-radius);
  background-color: var(--faq-bg);
  color: var(--faq-fg);
  transition: background-color var(--duration-ui) var(--ease-hover);
}

.c-faq-item__trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-control);
  width: 100%;
  text-align: left;
  cursor: pointer;
}

.c-faq-item__trigger:focus-visible {
  outline: var(--border-width-track) solid var(--accent-primary);
  outline-offset: var(--p-border-2);
  border-radius: var(--radius-badge);
}

.c-faq-item__question {
  font-family: var(--font-sans);
  font-size: var(--text-size-lead);
  font-weight: 500;
  line-height: var(--p-line-height-snug);
  color: var(--faq-fg);
}

.c-faq-item__chevron {
  flex-shrink: 0;
  transform: rotate(0deg);
  transition: transform var(--duration-ui) var(--ease-out-expo);
}

.c-faq-item.is-open .c-faq-item__chevron {
  transform: rotate(180deg);
}

.c-faq-item__panel {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition:
    grid-template-rows var(--duration-panel) var(--ease-out-expo),
    opacity var(--duration-ui) var(--ease-out-expo);
}

.c-faq-item.is-open .c-faq-item__panel {
  grid-template-rows: 1fr;
  opacity: 1;
}

.c-faq-item__panel-inner {
  overflow: hidden;
}

.c-faq-item__answer {
  padding-top: var(--space-element);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  font-weight: 400;
  line-height: var(--p-line-height-normal);
  color: var(--faq-answer-fg);
}
</style>
