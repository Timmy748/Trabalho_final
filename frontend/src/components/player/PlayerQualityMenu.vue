<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { Sliders } from 'kubai-icons-vue/line';
import { useVideoPlayer } from '@/composables/player';

const player = useVideoPlayer();

const rootEl = ref<HTMLElement | null>(null);
const triggerEl = ref<HTMLButtonElement | null>(null);
const isOpen = ref(false);

function handleDocumentPointerDown(event: PointerEvent): void {
  const target = event.target;
  if (target instanceof Node && rootEl.value?.contains(target)) {
    return;
  }
  closeMenu();
}

function attachDocumentListeners(): void {
  if (typeof document === 'undefined') {
    return;
  }
  document.addEventListener('pointerdown', handleDocumentPointerDown);
}

function detachDocumentListeners(): void {
  if (typeof document === 'undefined') {
    return;
  }
  document.removeEventListener('pointerdown', handleDocumentPointerDown);
}

function openMenu(): void {
  if (isOpen.value) {
    return;
  }
  isOpen.value = true;
  attachDocumentListeners();
}

function closeMenu(): void {
  if (!isOpen.value) {
    return;
  }
  isOpen.value = false;
  detachDocumentListeners();
}

function toggleMenu(): void {
  if (isOpen.value) {
    closeMenu();
    return;
  }
  openMenu();
}

function selectQuality(index: number): void {
  player.setQuality(index);
  closeMenu();
}

function handleKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && isOpen.value) {
    event.preventDefault();
    closeMenu();
    triggerEl.value?.focus();
  }
}

onBeforeUnmount(() => {
  detachDocumentListeners();
});
</script>

<template>
  <div
    ref="rootEl"
    class="c-player-quality"
    :class="{ 'is-open': isOpen }"
    @keydown="handleKeyDown"
  >
    <button
      ref="triggerEl"
      type="button"
      class="c-player-quality__trigger"
      aria-haspopup="menu"
      :aria-expanded="isOpen ? 'true' : 'false'"
      aria-label="Qualidade do vídeo"
      data-kubai-trigger
      @click="toggleMenu"
    >
      <Sliders
        class="c-player-quality__icon"
        :size="20"
        color="currentColor"
        variant="fill"
        trigger="parent"
        aria-hidden="true"
      />
    </button>
    <Transition name="c-player-quality-popover">
      <div
        v-if="isOpen"
        role="menu"
        aria-label="Selecionar qualidade"
        class="c-player-quality__menu"
      >
        <button
          v-for="level in player.qualities.value"
          :key="level.index"
          type="button"
          role="menuitemradio"
          class="c-player-quality__option"
          :class="{ 'is-selected': level.index === player.activeQualityIndex.value }"
          :aria-checked="level.index === player.activeQualityIndex.value ? 'true' : 'false'"
          @click="selectQuality(level.index)"
        >
          <span class="c-player-quality__label">{{ level.label }}</span>
          <span
            v-if="level.index === player.activeQualityIndex.value"
            class="c-player-quality__indicator"
            aria-hidden="true"
          />
        </button>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.c-player-quality {
  --player-control-size: 44px;
  --player-control-fg: var(--text-on-accent);
  --player-control-hover-bg: rgba(255, 255, 255, 0.14);
  --player-menu-bg: var(--surface-overlay);
  --player-menu-radius: var(--radius-card);

  position: relative;
  display: inline-flex;
  align-items: center;
}

.c-player-quality__trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: var(--player-control-size);
  min-height: var(--player-control-size);
  padding: 0;
  border: 0;
  border-radius: var(--radius-control);
  background-color: transparent;
  color: var(--player-control-fg);
  cursor: pointer;
  user-select: none;
  transition:
    transform var(--duration-micro) var(--ease-out-expo),
    background-color var(--duration-micro) var(--ease-hover);
}

.c-player-quality__trigger:hover,
.c-player-quality.is-open .c-player-quality__trigger {
  background-color: var(--player-control-hover-bg);
}

.c-player-quality__trigger:active {
  transform: scale(0.94);
}

.c-player-quality__trigger:focus-visible {
  outline: var(--border-width-track) solid var(--text-on-accent);
  outline-offset: var(--p-border-2);
}

.c-player-quality__icon {
  display: block;
  flex-shrink: 0;
}

.c-player-quality__menu {
  position: absolute;
  bottom: calc(100% + var(--space-compact));
  right: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  min-width: 128px;
  padding: var(--space-tight);
  border-radius: var(--player-menu-radius);
  background-color: var(--player-menu-bg);
  transform-origin: bottom right;
}

.c-player-quality__option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-compact);
  width: 100%;
  min-height: 36px;
  padding: var(--space-compact) var(--space-element);
  border: 0;
  border-radius: var(--radius-chip);
  background-color: transparent;
  color: var(--player-control-fg);
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color var(--duration-micro) var(--ease-hover),
    color var(--duration-micro) var(--ease-hover);
}

.c-player-quality__option:hover {
  background-color: var(--player-control-hover-bg);
}

.c-player-quality__option.is-selected {
  font-weight: 700;
  color: var(--text-accent);
}

.c-player-quality__option:focus-visible {
  outline: var(--border-width-track) solid var(--text-on-accent);
  outline-offset: -2px;
}

.c-player-quality__indicator {
  width: 6px;
  height: 6px;
  border-radius: var(--radius-control);
  background-color: currentColor;
  flex-shrink: 0;
}

.c-player-quality-popover-enter-active,
.c-player-quality-popover-leave-active {
  transition:
    opacity 160ms var(--ease-out-expo),
    transform 160ms var(--ease-out-expo);
}

.c-player-quality-popover-enter-from,
.c-player-quality-popover-leave-to {
  opacity: 0;
  transform: scale(0.92) translateY(4px);
}
</style>
