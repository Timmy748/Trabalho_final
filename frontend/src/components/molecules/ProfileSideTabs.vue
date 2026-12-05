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

export type ProfileSideTabIcon =
  | 'account'
  | 'preferences'
  | 'plans'
  | 'courses'
  | 'students'
  | 'logout';
export type ProfileSideTabIntent = 'default' | 'danger';

export interface ProfileSideTabItem {
  id: string;
  label: string;
  icon: ProfileSideTabIcon;
  intent?: ProfileSideTabIntent | undefined;
}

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

const DEFAULT_ITEM_HEIGHT = 43;
const TRACK_WIDTH = 14;
const BASELINE_X = 2;
const WAVE_AMPLITUDE = 7;
const WAVE_SIGMA = 22;
const WAVE_SAMPLES = 48;

const gradientId = useId();
const listRef = ref<HTMLDivElement | null>(null);
const itemElements = new Map<string, HTMLButtonElement>();
const hoveredId = ref<string | null>(null);
const measuredHeight = ref(0);
const measuredCenters = ref<Record<string, number>>({});

function setItemRef(id: string, element: unknown): void {
  if (element instanceof HTMLButtonElement) {
    itemElements.set(id, element);
  } else {
    itemElements.delete(id);
  }
}

function measureLayout(): void {
  const listEl = listRef.value;
  if (!listEl) {
    return;
  }

  const nextCenters: Record<string, number> = {};
  let sumHeight = 0;

  for (const item of props.items) {
    const el = itemElements.get(item.id);
    if (el && el.offsetHeight > 0) {
      nextCenters[item.id] = el.offsetTop + el.offsetHeight / 2;
      sumHeight += el.offsetHeight;
    }
  }

  const nextTotalHeight = listEl.offsetHeight > 0 ? listEl.offsetHeight : sumHeight;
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

const targetId = computed(() => {
  if (hoveredId.value && props.items.some((item) => item.id === hoveredId.value)) {
    return hoveredId.value;
  }
  if (props.items.some((item) => item.id === props.activeId)) {
    return props.activeId;
  }
  return null;
});

const targetItem = computed(() => {
  if (!targetId.value) {
    return null;
  }
  return props.items.find((item) => item.id === targetId.value) ?? null;
});

const targetCenterY = computed(() => {
  const id = targetId.value;
  if (!id) {
    return totalHeight.value / 2;
  }
  const measured = measuredCenters.value[id];
  if (measured !== undefined) {
    return measured;
  }
  const index = props.items.findIndex((item) => item.id === id);
  if (index < 0) {
    return totalHeight.value / 2;
  }
  return (index + 0.5) * DEFAULT_ITEM_HEIGHT;
});

const targetAmplitude = computed(() => (targetId.value ? WAVE_AMPLITUDE : 0));

const currentCenterY = ref(targetCenterY.value);
const currentAmplitude = ref(targetAmplitude.value);

let velocityY = 0;
let velocityAmplitude = 0;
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

  const nextCenter = stepSpring(currentCenterY.value, targetCenterY.value, velocityY, {
    stiffness: 320,
    damping: 28,
    dt,
  });
  const nextAmplitude = stepSpring(
    currentAmplitude.value,
    targetAmplitude.value,
    velocityAmplitude,
    {
      stiffness: 320,
      damping: 28,
      dt,
    },
  );

  currentCenterY.value = nextCenter.value;
  velocityY = nextCenter.velocity;
  currentAmplitude.value = nextAmplitude.value;
  velocityAmplitude = nextAmplitude.velocity;

  if (nextCenter.done && nextAmplitude.done) {
    stopAnimation();
    return;
  }

  rafId = requestAnimationFrame(tickAnimation);
}

function syncWave(): void {
  if (prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
    stopAnimation();
    currentCenterY.value = targetCenterY.value;
    currentAmplitude.value = targetAmplitude.value;
    velocityY = 0;
    velocityAmplitude = 0;
    return;
  }

  if (rafId === null) {
    lastFrameTime = null;
    rafId = requestAnimationFrame(tickAnimation);
  }
}

watch([targetCenterY, targetAmplitude], () => {
  syncWave();
});

watch(
  () => props.items,
  async () => {
    await nextTick();
    measureLayout();
    syncWave();
  },
  { deep: true },
);

onMounted(() => {
  measureLayout();
  currentCenterY.value = targetCenterY.value;
  currentAmplitude.value = targetAmplitude.value;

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
    centerY: currentCenterY.value,
    amplitude: currentAmplitude.value,
    sigma: WAVE_SIGMA,
    samples: WAVE_SAMPLES,
  }),
);

const accentStrokeColor = computed(() =>
  targetItem.value?.intent === 'danger' ? 'var(--status-danger)' : 'var(--accent-primary)',
);

const viewBox = computed(() => `0 0 ${TRACK_WIDTH} ${totalHeight.value}`);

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
      :viewBox="viewBox"
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          :id="gradientId"
          gradientUnits="userSpaceOnUse"
          x1="0"
          :y1="currentCenterY - 40"
          x2="0"
          :y2="currentCenterY + 40"
        >
          <stop offset="0%" :stop-color="accentStrokeColor" stop-opacity="0" />
          <stop offset="50%" :stop-color="accentStrokeColor" stop-opacity="1" />
          <stop offset="100%" :stop-color="accentStrokeColor" stop-opacity="0" />
        </linearGradient>
      </defs>
      <path
        class="c-profile-tabs__track-base"
        :d="wavePath"
        fill="none"
        stroke="var(--border-subtle)"
        stroke-width="2"
        stroke-linecap="round"
      />
      <path
        v-if="targetId"
        class="c-profile-tabs__track-accent"
        :d="wavePath"
        fill="none"
        :stroke="`url(#${gradientId})`"
        stroke-width="2"
        stroke-linecap="round"
      />
    </svg>

    <div ref="listRef" class="c-profile-tabs__list">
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
  align-items: stretch;
  min-width: 146px;
}

.c-profile-tabs__track {
  flex: 0 0 14px;
  width: 14px;
  overflow: visible;
}

.c-profile-tabs__list {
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
