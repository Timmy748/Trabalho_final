<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { BookStack, Map } from 'kubai-icons-vue/line';
import NavLink from '@/components/atoms/NavLink.vue';
import UserAvatar from '@/components/atoms/UserAvatar.vue';
import { resolveAssetUrl } from '@/composables/api/uploads';

export type AppHeaderRoute = 'courses' | 'plans' | 'profile' | 'lesson';

export interface AppHeaderProps {
  title: string;
  subtitle?: string | null | undefined;
  activeRoute?: AppHeaderRoute | undefined;
  avatarSrc?: string | null | undefined;
  username?: string | null | undefined;
  isAuthenticated?: boolean | undefined;
}

const props = withDefaults(defineProps<AppHeaderProps>(), {
  subtitle: null,
  activeRoute: undefined,
  avatarSrc: null,
  username: null,
  isAuthenticated: false,
});

const resolvedAvatarSrc = computed(() => resolveAssetUrl(props.avatarSrc));

const avatarLabel = computed(() => {
  if (props.username?.trim()) {
    return `Perfil de ${props.username}`;
  }
  return 'Perfil da conta';
});
</script>

<template>
  <header class="c-app-header">
    <RouterLink to="/cursos" class="c-app-header__identity">
      <span class="c-app-header__title">{{ props.title }}</span>
      <span v-if="props.subtitle" class="c-app-header__subtitle">{{ props.subtitle }}</span>
    </RouterLink>

    <div class="c-app-header__actions">
      <nav class="c-app-header__nav" aria-label="Navegação principal">
        <NavLink
          label="Cursos"
          to="/cursos"
          :active="props.activeRoute === 'courses'"
        >
          <template #icon>
            <BookStack :size="16" color="currentColor" variant="fill" trigger="parent" />
          </template>
        </NavLink>
        <NavLink
          label="planos"
          to="/planos"
          :active="props.activeRoute === 'plans'"
        >
          <template #icon>
            <Map :size="16" color="currentColor" variant="fill" trigger="parent" />
          </template>
        </NavLink>
        <NavLink
          v-if="!props.isAuthenticated"
          label="Entrar"
          to="/entrar"
          class="c-app-header__login-link"
        />
      </nav>

      <RouterLink
        to="/perfil/conta"
        class="c-app-header__avatar-frame"
        :class="{ 'is-active': props.activeRoute === 'profile' }"
        :aria-label="avatarLabel"
        data-kubai-trigger
      >
        <UserAvatar
          :src="resolvedAvatarSrc"
          :username="props.username ?? ''"
        />
      </RouterLink>
    </div>
  </header>
</template>

<style scoped>
.c-app-header {
  --header-bg: var(--surface-muted);
  --header-fg: var(--text-primary);
  --header-subtitle-fg: var(--text-primary);
  --header-radius: var(--radius-card);
  --header-padding: var(--space-control);
  --header-gap: var(--space-card);
  --header-avatar-size: 48px;
  --header-max-width: 1360px;

  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--header-gap);
  width: 100%;
  max-width: var(--header-max-width);
  margin-inline: auto;
  padding: var(--header-padding);
  border-radius: var(--header-radius);
  background-color: var(--header-bg);
  color: var(--header-fg);
}

.c-app-header__identity {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-width: 0;
  color: inherit;
  text-decoration: none;
  transition: opacity var(--duration-ui) var(--ease-hover);
}

.c-app-header__identity:hover {
  opacity: 0.8;
}

.c-app-header__title {
  color: var(--header-fg);
  font-family: var(--font-sans);
  font-size: var(--text-size-heading);
  font-weight: 500;
  line-height: var(--p-line-height-tight);
}

.c-app-header__subtitle {
  color: var(--header-subtitle-fg);
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 400;
  line-height: var(--p-line-height-tight);
}

.c-app-header__actions {
  display: flex;
  align-items: center;
  gap: var(--header-gap);
  flex-shrink: 0;
}

.c-app-header__nav {
  display: flex;
  align-items: center;
}

.c-app-header__nav :deep(.c-app-header__login-link:not(:hover):not(.is-active)) {
  --link-fg: var(--text-secondary);
}

.c-app-header__avatar-frame {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: var(--header-avatar-size);
  height: var(--header-avatar-size);
  border-radius: var(--radius-card);
  transition: transform var(--duration-micro) var(--ease-out-expo);
}

.c-app-header__avatar-frame :deep(.c-user-avatar) {
  width: 100%;
  height: 100%;
}

.c-app-header__avatar-frame:hover {
  transform: translateY(-1px);
}

.c-app-header__avatar-frame.is-active {
  outline: 2px solid var(--accent-primary);
  outline-offset: 2px;
}

@media (max-width: 640px) {
  .c-app-header {
    --header-gap: var(--space-element);
    --header-avatar-size: 40px;

    flex-wrap: wrap;
  }
}
</style>
