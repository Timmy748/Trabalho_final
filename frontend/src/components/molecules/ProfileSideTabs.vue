<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import {
  BookStack,
  DoorOpen,
  Newspaper,
  Settings,
  User,
  UserGroup,
} from 'kubai-icons-vue/line';
import { buildGaussianWaveSvgPath, stepSpring } from '@/utils/gaussian-wave';
import type {
  ProfileSideTabIcon,
  ProfileSideTabIntent,
  ProfileSideTabItem,
} from '@/composables/useAccountNavigation';

export type { ProfileSideTabIcon, ProfileSideTabIntent, ProfileSideTabItem };

export interface ProfileSideTabsProps {
  items: readonly ProfileSideTabItem[];
  activeId: string;
}

const props = defineProps<ProfileSideTabsProps>();

const emit = defineEmits<{
  select: [id: string];
}>();

const ICON_MAP = {
  account: User,
  preferences: Settings,
  plans: Newspaper,
  courses: BookStack,
  students: UserGroup,
  logout: DoorOpen,
} as const;

const DEFAULT_ITEM_HEIGHT = 36;
const TRACK_WIDTH = 18;
const BASELINE_X = 2;
const ACTIVE_AMPLITUDE = 7;
const ACTIVE_SIGMA = 9;
const HOVER_AMPLITUDE = 4;
const HOVER_SIGMA = 11;
const CLIP_SEGMENT_HEIGHT = 22;
const CLIP_HORIZONTAL_BLEED = 24;
const TRAVEL_FLATTEN_DISTANCE = 36;
const WAVE_SAMPLES = 72;

const clipPathId = useId();
const listRef = ref<HTMLDivElement | null>(null);
const itemElements = new Map<string, HTMLButtonElement>();
const hoveredId = ref<string | null>(null);
const pointerLocalY = ref<number | null>(null);
const measuredHeight = ref(0);
const measuredCenters = ref<Record<string, number>>({});

function setItemRef(id: string, element: unknown): void {
  if (element instanceof HTMLButtonElement) {
    itemElements.set(id, element);
  } else {
    itemElements.delete(id);
  }
}

function resolveItemCenterY(id: string | null): number | null {
  if (!id) {
    return null;
  }
  const measured = measuredCenters.value[id];
  if (measured !== undefined) {
    return measured;
  }
  const index = props.items.findIndex((item) => item.id === id);
  if (index < 0) {
    return null;
  }
  return (index + 0.5) * DEFAULT_ITEM_HEIGHT;
}

function measureLayout(): void {
  const listEl = listRef.value;
  if (!listEl) {
    return;
  }

  const listRect = listEl.getBoundingClientRect();
  const useRects = listRect.height > 0;
  const nextCenters: Record<string, number> = {};
  let sumHeight = 0;

  for (const item of props.items) {
    const el = itemElements.get(item.id);
    if (!el) {
      continue;
    }

    if (useRects) {
      const btnRect = el.getBoundingClientRect();
      if (btnRect.height > 0) {
        nextCenters[item.id] = btnRect.top - listRect.top + btnRect.height / 2;
        sumHeight += btnRect.height;
        continue;
      }
    }

    if (el.offsetHeight > 0) {
      nextCenters[item.id] = el.offsetTop + el.offsetHeight / 2;
      sumHeight += el.offsetHeight;
    }
  }

  const nextTotalHeight = useRects
    ? listRect.height
    : listEl.offsetHeight > 0
      ? listEl.offsetHeight
      : sumHeight;

  if (nextTotalHeight > 0) {
    measuredHeight.value = nextTotalHeight;
    measuredCenters.value = nextCenters;
  }
}

const totalHeight = computed(() => {
  if (measuredHeight.value > 0) {
    return measuredHeight.value;
  }
  return Math.max(1, props.items.length) * DEFAULT_ITEM_HEIGHT;
});

const activeItem = computed(
  () => props.items.find((item) => item.id === props.activeId) ?? null,
);

const targetActiveY = computed(() => {
  const center = resolveItemCenterY(activeItem.value?.id ?? null);
  return center ?? totalHeight.value / 2;
});

const hasHoverTarget = computed(
  () =>
    pointerLocalY.value !== null ||
    (hoveredId.value !== null && props.items.some((item) => item.id === hoveredId.value)),
);

const targetHoverY = computed(() => {
  if (pointerLocalY.value !== null) {
    return pointerLocalY.value;
  }
  const hoverCenter = resolveItemCenterY(hoveredId.value);
  if (hoverCenter !== null) {
    return hoverCenter;
  }
  return targetActiveY.value;
});

const targetHoverAmplitude = computed(() => (hasHoverTarget.value ? HOVER_AMPLITUDE : 0));

const currentActiveY = ref(targetActiveY.value);
const currentActiveAmplitude = ref(activeItem.value !== null ? ACTIVE_AMPLITUDE : 0);
const currentHoverY = ref(targetHoverY.value);
const currentHoverAmplitude = ref(targetHoverAmplitude.value);

const targetActiveAmplitude = computed(() => {
  if (activeItem.value === null) {
    return 0;
  }
  const distance = Math.abs(currentActiveY.value - targetActiveY.value);
  const flattenFactor = Math.max(0.15, 1 - distance / TRAVEL_FLATTEN_DISTANCE);
  return ACTIVE_AMPLITUDE * flattenFactor;
});

let velocityActiveY = 0;
let velocityActiveAmp = 0;
let velocityHoverY = 0;
let velocityHoverAmp = 0;
let rafId: number | null = null;
let lastFrameTime: number | null = null;
let resizeObserver: ResizeObserver | null = null;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function stopAnimation(): void {
  if (rafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(rafId);
  }
  rafId = null;
  lastFrameTime = null;
}

function tickAnimation(timestamp: number): void {
  const dt =
    lastFrameTime === null
      ? 1 / 60
      : Math.min(0.05, Math.max(1 / 120, (timestamp - lastFrameTime) / 1000));
  lastFrameTime = timestamp;

  const nextActiveY = stepSpring(currentActiveY.value, targetActiveY.value, velocityActiveY, {
    stiffness: 320,
    damping: 28,
    dt,
  });
  currentActiveY.value = nextActiveY.value;
  velocityActiveY = nextActiveY.velocity;

  const desiredActiveAmp = targetActiveAmplitude.value;
  const nextActiveAmp = stepSpring(
    currentActiveAmplitude.value,
    desiredActiveAmp,
    velocityActiveAmp,
    {
      stiffness: 300,
      damping: 26,
      dt,
    },
  );
  currentActiveAmplitude.value = nextActiveAmp.value;
  velocityActiveAmp = nextActiveAmp.velocity;

  const nextHoverY = stepSpring(currentHoverY.value, targetHoverY.value, velocityHoverY, {
    stiffness: 380,
    damping: 30,
    dt,
  });
  currentHoverY.value = nextHoverY.value;
  velocityHoverY = nextHoverY.velocity;

  const nextHoverAmp = stepSpring(
    currentHoverAmplitude.value,
    targetHoverAmplitude.value,
    velocityHoverAmp,
    {
      stiffness: 340,
      damping: 28,
      dt,
    },
  );
  currentHoverAmplitude.value = nextHoverAmp.value;
  velocityHoverAmp = nextHoverAmp.velocity;

  if (nextActiveY.done && nextActiveAmp.done && nextHoverY.done && nextHoverAmp.done) {
    stopAnimation();
    return;
  }

  rafId = requestAnimationFrame(tickAnimation);
}

function syncWave(snapImmediately = false): void {
  if (snapImmediately || prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
    stopAnimation();
    currentActiveY.value = targetActiveY.value;
    currentActiveAmplitude.value = activeItem.value !== null ? ACTIVE_AMPLITUDE : 0;
    currentHoverY.value = targetHoverY.value;
    currentHoverAmplitude.value = targetHoverAmplitude.value;
    velocityActiveY = 0;
    velocityActiveAmp = 0;
    velocityHoverY = 0;
    velocityHoverAmp = 0;
    return;
  }

  if (rafId === null) {
    lastFrameTime = null;
    rafId = requestAnimationFrame(tickAnimation);
  }
}

watch([targetActiveY, targetHoverY, targetHoverAmplitude], () => {
  syncWave();
});

watch(
  () => props.activeId,
  () => {
    measureLayout();
    syncWave();
  },
);

watch(
  () => props.items,
  async () => {
    await nextTick();
    measureLayout();
    syncWave(true);
  },
  { deep: true },
);

onMounted(() => {
  measureLayout();
  syncWave(true);

  if (typeof ResizeObserver !== 'undefined' && listRef.value) {
    resizeObserver = new ResizeObserver(() => {
      measureLayout();
    });
    resizeObserver.observe(listRef.value);
  }
});

onBeforeUnmount(() => {
  stopAnimation();
  resizeObserver?.disconnect();
  resizeObserver = null;
});

const wavePath = computed(() =>
  buildGaussianWaveSvgPath({
    totalHeight: totalHeight.value,
    baselineX: BASELINE_X,
    centerY: currentActiveY.value,
    amplitude: currentActiveAmplitude.value,
    sigma: ACTIVE_SIGMA,
    hoverCenterY: currentHoverY.value,
    hoverAmplitude: currentHoverAmplitude.value,
    hoverSigma: HOVER_SIGMA,
    samples: WAVE_SAMPLES,
  }),
);

const clipRectY = computed(() => {
  const maxTop = Math.max(0, totalHeight.value - CLIP_SEGMENT_HEIGHT);
  return Math.max(0, Math.min(maxTop, currentActiveY.value - CLIP_SEGMENT_HEIGHT / 2));
});

const accentStrokeColor = computed(() =>
  activeItem.value?.intent === 'danger' ? 'var(--status-danger)' : 'var(--accent-primary)',
);

const viewBox = computed(() => `0 0 ${TRACK_WIDTH} ${totalHeight.value}`);

function updatePointerPosition(clientY: number): void {
  const listEl = listRef.value;
  if (!listEl || !Number.isFinite(clientY)) {
    return;
  }
  const rect = listEl.getBoundingClientRect();
  if (rect.height <= 0) {
    return;
  }
  const clamped = Math.max(0, Math.min(totalHeight.value, clientY - rect.top));
  pointerLocalY.value = clamped;
}

function onListPointerMove(event: PointerEvent | MouseEvent): void {
  updatePointerPosition(event.clientY);
}

function onListPointerLeave(): void {
  pointerLocalY.value = null;
  hoveredId.value = null;
}

function onItemEnter(id: string): void {
  hoveredId.value = id;
}

function onItemLeave(id: string): void {
  if (hoveredId.value === id) {
    hoveredId.value = null;
  }
}
</script>

<template>
  <nav class="c-profile-tabs" aria-label="Navegação do perfil">
    <svg
      class="c-profile-tabs__track"
      :width="TRACK_WIDTH"
      :height="totalHeight"
      :style="{ height: `${totalHeight}px` }"
      :viewBox="viewBox"
      aria-hidden="true"
    >
      <defs>
        <clipPath :id="clipPathId">
          <rect
            class="c-profile-tabs__clip-rect"
            :x="-CLIP_HORIZONTAL_BLEED"
            :y="clipRectY"
            :width="TRACK_WIDTH + CLIP_HORIZONTAL_BLEED * 2"
            :height="CLIP_SEGMENT_HEIGHT"
            rx="2"
          />
        </clipPath>
      </defs>
      <path
        class="c-profile-tabs__track-base"
        :d="wavePath"
        fill="none"
        stroke="var(--border-subtle)"
        stroke-width="1.5"
        stroke-linecap="round"
      />
      <path
        v-if="activeItem"
        class="c-profile-tabs__track-accent"
        :d="wavePath"
        fill="none"
        :stroke="accentStrokeColor"
        stroke-width="2"
        stroke-linecap="round"
        :clip-path="`url(#${clipPathId})`"
      />
    </svg>

    <div
      ref="listRef"
      class="c-profile-tabs__list"
      @pointermove="onListPointerMove"
      @mousemove="onListPointerMove"
      @pointerleave="onListPointerLeave"
      @mouseleave="onListPointerLeave"
    >
      <button
        v-for="item in items"
        :key="item.id"
        :ref="(el) => setItemRef(item.id, el)"
        type="button"
        class="c-profile-tabs__item"
        :class="{
          'is-active': item.id === activeId,
          'is-hovered': hoveredId === item.id,
          'is-danger': item.intent === 'danger',
        }"
        :aria-current="item.id === activeId ? 'page' : undefined"
        data-kubai-trigger
        @click="emit('select', item.id)"
        @mouseenter="onItemEnter(item.id)"
        @mouseleave="onItemLeave(item.id)"
        @pointerenter="onItemEnter(item.id)"
        @pointerleave="onItemLeave(item.id)"
      >
        <span class="c-profile-tabs__icon">
          <component
            :is="ICON_MAP[item.icon]"
            :size="16"
            color="currentColor"
            variant="fill"
            trigger="parent"
          />
        </span>
        <span class="c-profile-tabs__label">{{ item.label }}</span>
      </button>
    </div>
  </nav>
</template>

<style scoped>
.c-profile-tabs {
  display: flex;
  align-items: flex-start;
  min-width: 146px;
}

.c-profile-tabs__track {
  flex: 0 0 18px;
  width: 18px;
  align-self: flex-start;
  overflow: visible;
}

.c-profile-tabs__list {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}

.c-profile-tabs__item {
  --tab-fg: var(--text-primary);
  --tab-icon-fg: var(--text-secondary);
  --tab-shift: 0px;

  display: flex;
  align-items: center;
  gap: var(--space-compact);
  width: 100%;
  padding: var(--space-element) var(--space-control) var(--space-element) var(--space-element);
  border: 0;
  background: transparent;
  color: var(--tab-fg);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  font-weight: 400;
  line-height: var(--p-line-height-tight);
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
  transform: translateX(var(--tab-shift, 0px));
  transition:
    color var(--duration-micro) var(--ease-out-expo),
    transform var(--duration-micro) var(--ease-out-expo);
}

.c-profile-tabs__item.is-active {
  --tab-fg: var(--text-accent);
  --tab-icon-fg: var(--text-accent);
  --tab-shift: 4px;
}

.c-profile-tabs__item.is-hovered {
  --tab-shift: 4px;
}

.c-profile-tabs__item.is-hovered:not(.is-danger) {
  --tab-fg: var(--text-accent);
  --tab-icon-fg: var(--text-accent);
}

.c-profile-tabs__item.is-danger {
  --tab-fg: var(--status-danger);
  --tab-icon-fg: var(--status-danger);
}

.c-profile-tabs__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: var(--tab-icon-fg);
  transition: color var(--duration-micro) var(--ease-out-expo);
}

.c-profile-tabs__label {
  flex: 1;
  min-width: 0;
}
</style>
