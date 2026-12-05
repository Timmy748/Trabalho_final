<script setup lang="ts">
export interface QuoteBlockProps {
  text: string;
}

defineProps<QuoteBlockProps>();
</script>

<template>
  <blockquote class="c-quote">
    {{ text }}
  </blockquote>
</template>

<style scoped>
.c-quote {
  --quote-bg: var(--surface-muted);
  --quote-fg: var(--text-primary);
  --quote-radius: var(--radius-card);

  display: block;
  padding: var(--space-feature);
  border-radius: var(--quote-radius);
  background-color: var(--quote-bg);
  color: var(--quote-fg);
  font-family: var(--font-sans);
  font-size: var(--text-size-lead);
  font-weight: 700;
  line-height: var(--p-line-height-normal);
}
</style>
