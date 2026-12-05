<script setup lang="ts">
import { computed } from 'vue';
import AppHeader from '@/components/molecules/AppHeader.vue';
import ProfileSideTabs from '@/components/molecules/ProfileSideTabs.vue';
import { resolveAssetUrl, useAuthSession } from '@/composables/api';
import {
  useAccountNavigation,
  type AccountSidebarTabId,
} from '@/composables/useAccountNavigation';

export type AdminShellTab = AccountSidebarTabId;

export interface AdminShellProps {
  activeTab: AdminShellTab;
}

const props = defineProps<AdminShellProps>();

defineSlots<{
  default?: () => unknown;
}>();

const session = useAuthSession();
const { sidebarItems, logoutError, navigateSidebarTab } = useAccountNavigation();

const currentUser = computed(() => session.user.value);
const isAuthenticated = computed(() => session.isAuthenticated.value);
const headerTitle = computed(() => currentUser.value?.username ?? 'Perfil');
const headerSubtitle = computed(() => currentUser.value?.active_plan?.plan_name ?? null);
const resolvedHeaderAvatar = computed(() =>
  resolveAssetUrl(currentUser.value?.profile_picture),
);

function handleSideTabSelect(id: string): void {
  void navigateSidebarTab(id);
}
</script>

<template>
  <div class="c-admin-shell">
    <AppHeader
      :title="headerTitle"
      :subtitle="headerSubtitle"
      active-route="profile"
      :avatar-src="resolvedHeaderAvatar"
      :username="currentUser?.username ?? null"
      :is-authenticated="isAuthenticated"
    />

    <main class="c-admin-shell__layout">
      <aside class="c-admin-shell__sidebar">
        <ProfileSideTabs
          :items="sidebarItems"
          :active-id="props.activeTab"
          @select="handleSideTabSelect"
        />

        <p
          v-if="logoutError"
          class="c-admin-shell__feedback"
          role="alert"
        >
          {{ logoutError }}
        </p>
      </aside>

      <section class="c-admin-shell__content">
        <slot />
      </section>
    </main>
  </div>
</template>

<style scoped>
.c-admin-shell {
  --admin-max-width: 1360px;
  --admin-sidebar-width: 200px;

  display: flex;
  flex-direction: column;
  gap: var(--space-section);
  min-height: 100vh;
  padding: var(--space-card) var(--space-section) var(--space-section);
  background-color: var(--surface-canvas);
  color: var(--text-primary);
}

.c-admin-shell__layout {
  display: grid;
  grid-template-columns: var(--admin-sidebar-width) minmax(0, 1fr);
  align-items: start;
  gap: var(--space-section);
  width: 100%;
  max-width: var(--admin-max-width);
  margin-inline: auto;
}

.c-admin-shell__sidebar {
  display: flex;
  flex-direction: column;
  gap: var(--space-element);
}

.c-admin-shell__content {
  display: flex;
  flex-direction: column;
  width: 100%;
  min-width: 0;
}

.c-admin-shell__feedback {
  padding: var(--space-element) var(--space-control);
  border-radius: var(--radius-chip);
  background-color: var(--status-hard-bg);
  color: var(--status-danger);
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  line-height: var(--p-line-height-snug);
}

@media (max-width: 768px) {
  .c-admin-shell {
    gap: var(--space-card);
    padding: var(--space-control);
  }

  .c-admin-shell__layout {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-card);
  }
}
</style>
