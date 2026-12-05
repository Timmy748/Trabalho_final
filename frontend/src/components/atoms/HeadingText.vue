<script setup lang="ts">
export type HeadingElement = 'h1' | 'h2' | 'h3' | 'p' | 'span';
export type HeadingSize = 'caption' | 'body' | 'lead' | 'heading' | 'title' | 'display';
export type HeadingWeight = 'regular' | 'medium' | 'bold';
export type HeadingTone = 'primary' | 'secondary' | 'accent';

export interface HeadingTextProps {
  as?: HeadingElement | undefined;
  size?: HeadingSize | undefined;
  weight?: HeadingWeight | undefined;
  tone?: HeadingTone | undefined;
}

withDefaults(defineProps<HeadingTextProps>(), {
  as: 'h2',
  size: 'heading',
  weight: 'bold',
  tone: 'primary',
});
</script>

<template>
  <component
    :is="as"
    class="c-heading"
    :class="[
      `c-heading--size-${size}`,
      `c-heading--weight-${weight}`,
      `c-heading--tone-${tone}`,
    ]"
  >
    <slot />
  </component>
</template>

<style scoped>
.c-heading {
  --heading-fg: var(--text-primary);
  --heading-size: var(--text-size-heading);
  --heading-weight: 700;
  --heading-leading: var(--p-line-height-tight);

  color: var(--heading-fg);
  font-family: var(--font-sans);
  font-size: var(--heading-size);
  font-weight: var(--heading-weight);
  line-height: var(--heading-leading);
}

.c-heading--size-caption {
  --heading-size: var(--text-size-caption);
  --heading-leading: var(--p-line-height-snug);
}

.c-heading--size-body {
  --heading-size: var(--text-size-body);
  --heading-leading: var(--p-line-height-normal);
}

.c-heading--size-lead {
  --heading-size: var(--text-size-lead);
  --heading-leading: var(--p-line-height-normal);
}

.c-heading--size-heading {
  --heading-size: var(--text-size-heading);
  --heading-leading: var(--p-line-height-tight);
}

.c-heading--size-title {
  --heading-size: var(--text-size-title);
  --heading-leading: var(--p-line-height-tight);
}

.c-heading--size-display {
  --heading-size: var(--text-size-display);
  --heading-leading: var(--p-line-height-tight);
}

.c-heading--weight-regular {
  --heading-weight: 400;
}

.c-heading--weight-medium {
  --heading-weight: 500;
}

.c-heading--weight-bold {
  --heading-weight: 700;
}

.c-heading--tone-primary {
  --heading-fg: var(--text-primary);
}

.c-heading--tone-secondary {
  --heading-fg: var(--text-secondary);
}

.c-heading--tone-accent {
  --heading-fg: var(--text-accent);
}
</style>
