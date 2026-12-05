<script setup lang="ts">
import { computed } from 'vue';
import {
  BadgeVerified,
  Check,
  Download,
  Layers,
  ShieldCheck,
  type KubaiIconComponent,
} from 'kubai-icons-vue/line';
import BaseButton from '@/components/atoms/BaseButton.vue';
import HeadingText from '@/components/atoms/HeadingText.vue';
import { formatCurrencyBRL } from '@/utils/formatters';

export type PlanFeatureIcon = 'verified' | 'courses' | 'support' | 'download';

export interface PlanFeature {
  icon: PlanFeatureIcon;
  text: string;
}

export interface PlanCardProps {
  name: string;
  value: number;
  features: readonly PlanFeature[];
  featured?: boolean | undefined;
  ctaLabel?: string | undefined;
  activePlan?: boolean | undefined;
  disabled?: boolean | undefined;
  loading?: boolean | undefined;
}

const props = withDefaults(defineProps<PlanCardProps>(), {
  featured: false,
  ctaLabel: 'assinar',
  activePlan: false,
  disabled: false,
  loading: false,
});

const emit = defineEmits<{
  subscribe: [];
}>();

const ICON_BY_KEY: Record<PlanFeatureIcon, KubaiIconComponent> = {
  verified: BadgeVerified,
  courses: Layers,
  support: ShieldCheck,
  download: Download,
};

const formattedPrice = computed(() =>
  formatCurrencyBRL(props.value, { includeSymbol: false }),
);

const cardClasses = computed(() => [
  'c-plan-card',
  props.featured ? 'is-featured' : 'is-default',
  {
    'is-active': props.activePlan,
    'is-disabled': props.disabled,
  },
]);

function handleSubscribe(): void {
  if (props.disabled || props.loading) {
    return;
  }
  emit('subscribe');
}
</script>

<template>
  <article :class="cardClasses">
    <div class="c-plan-card__header">
      <HeadingText
        as="h3"
        size="display"
        weight="medium"
        class="c-plan-card__title"
      >
        {{ props.name }}
      </HeadingText>

      <ul class="c-plan-card__features">
        <li
          v-for="(feature, index) in props.features"
          :key="`${feature.icon}-${index}`"
          class="c-plan-card__feature"
          data-kubai-trigger
        >
          <component
            :is="ICON_BY_KEY[feature.icon]"
            class="c-plan-card__feature-icon"
            :size="24"
            color="currentColor"
            variant="fill"
            trigger="parent"
            aria-hidden="true"
          />
          <span class="c-plan-card__feature-text">{{ feature.text }}</span>
        </li>
      </ul>
    </div>

    <div class="c-plan-card__footer">
      <p class="c-plan-card__price">
        {{ formattedPrice }}
      </p>

      <div class="c-plan-card__cta-wrapper">
        <BaseButton
          variant="primary"
          :label="props.ctaLabel"
          :disabled="props.disabled"
          :loading="props.loading"
          icon-position="left"
          class="c-plan-card__cta"
          @click="handleSubscribe"
        >
          <template v-if="props.activePlan" #icon>
            <Check :size="16" color="currentColor" variant="fill" trigger="parent" />
          </template>
          {{ props.ctaLabel }}
        </BaseButton>
      </div>
    </div>
  </article>
</template>

<style scoped>
.c-plan-card {
  --card-bg: var(--surface-canvas);
  --card-border: var(--border-subtle);
  --price-fg: var(--text-primary);
  --plan-padding: var(--space-feature);
  --plan-radius: var(--radius-card);
  --plan-gap: var(--space-section);
  --plan-feature-fg: var(--text-secondary);
  --plan-title-fg: var(--text-primary);

  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  gap: var(--plan-gap);
  padding: var(--plan-padding);
  border: var(--border-width-subtle) solid var(--card-border);
  border-radius: var(--plan-radius);
  background-color: var(--card-bg);
  color: var(--plan-title-fg);
  transition:
    background-color var(--duration-ui) var(--ease-hover),
    border-color var(--duration-ui) var(--ease-hover),
    transform var(--duration-ui) var(--ease-hover);
}

.c-plan-card.is-default {
  --card-bg: var(--surface-canvas);
  --card-border: var(--border-subtle);
  --price-fg: var(--text-primary);
  --plan-feature-fg: var(--text-secondary);
}

.c-plan-card.is-featured {
  --card-bg: var(--surface-muted);
  --card-border: transparent;
  --price-fg: var(--accent-primary);
  --plan-feature-fg: var(--text-primary);
}

.c-plan-card.is-active {
  --card-border: var(--accent-primary);
}

.c-plan-card.is-disabled {
  opacity: 0.72;
}

.c-plan-card__header {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  align-self: stretch;
  gap: var(--space-card);
}

.c-plan-card__features {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  align-self: stretch;
  gap: var(--space-control);
}

.c-plan-card__feature {
  display: flex;
  align-items: center;
  gap: var(--space-element);
  color: var(--plan-feature-fg);
  font-size: var(--text-size-body);
  font-weight: 400;
  line-height: var(--p-line-height-snug);
}

.c-plan-card__feature-icon {
  flex-shrink: 0;
}

.c-plan-card__footer {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-card);
}

.c-plan-card.is-featured .c-plan-card__footer {
  align-self: stretch;
}

.c-plan-card__price {
  color: var(--price-fg);
  font-family: var(--font-sans);
  font-size: var(--text-size-display);
  font-weight: 500;
  line-height: var(--p-line-height-tight);
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.c-plan-card__cta-wrapper {
  display: flex;
  justify-content: center;
}

.c-plan-card.is-featured .c-plan-card__cta-wrapper {
  width: 100%;
}

.c-plan-card.is-featured .c-plan-card__cta {
  width: 100%;
}
</style>
