<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import BaseButton from '@/components/atoms/BaseButton.vue';
import BaseInput from '@/components/atoms/BaseInput.vue';
import HeadingText from '@/components/atoms/HeadingText.vue';
import ThemeOptionPill from '@/components/atoms/ThemeOptionPill.vue';
import AppHeader from '@/components/molecules/AppHeader.vue';
import AvatarDropzone from '@/components/molecules/AvatarDropzone.vue';
import ProfileSideTabs, { type ProfileSideTabItem } from '@/components/molecules/ProfileSideTabs.vue';
import {
  resolveAssetUrl,
  useAuthSession,
  useGetUsersMe,
  usePatchUsersMe,
  usePostAuthLogout,
  usePostUploadImage,
} from '@/composables/api';
import {
  useThemePreference,
  type ThemePreference,
} from '@/composables/theme/useThemePreference';
import { isApiClientError, type PublicUserDto, type UserWithActivePlanDto } from '@/types/api';

export type ProfileTab = 'account' | 'preferences';

export interface ProfilePageProps {
  initialTab?: ProfileTab | undefined;
}

interface FeedbackMessage {
  tone: 'success' | 'error';
  message: string;
}

interface ThemeOption {
  theme: ThemePreference;
  label: string;
}

const SIDE_TAB_ITEMS: readonly ProfileSideTabItem[] = [
  { id: 'account', label: 'conta', icon: 'account' },
  { id: 'preferences', label: 'preferencias', icon: 'preferences' },
  { id: 'logout', label: 'sair', icon: 'logout', intent: 'danger' },
];

const THEME_OPTIONS: readonly ThemeOption[] = [
  { theme: 'light', label: 'claro' },
  { theme: 'dark', label: 'escuro' },
  { theme: 'system', label: 'sistema' },
];

const props = defineProps<ProfilePageProps>();

const route = useRoute();
const router = useRouter();

const session = useAuthSession();
const getUsersMeOp = useGetUsersMe();
const patchUsersMeOp = usePatchUsersMe();
const uploadImageOp = usePostUploadImage();
const logoutOp = usePostAuthLogout();
const { preference: themePreference, setThemePreference } = useThemePreference();

function isProfileTab(value: unknown): value is ProfileTab {
  return value === 'account' || value === 'preferences';
}

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

function resolveTabFromRoute(): ProfileTab | null {
  const metaTab = route.meta.tab ?? route.meta.profileTab;
  if (isProfileTab(metaTab)) {
    return metaTab;
  }
  if (route.path === '/perfil/preferencias' || route.path.endsWith('/preferencias')) {
    return 'preferences';
  }
  if (route.path === '/perfil/conta' || route.path.endsWith('/conta')) {
    return 'account';
  }
  return null;
}

const activeTab = ref<ProfileTab>(props.initialTab ?? resolveTabFromRoute() ?? 'account');
const username = ref('');
const email = ref('');
const pendingAvatarUrl = ref<string | null>(null);
const avatarPreviewDataUrl = ref<string | null>(null);
const avatarUploadError = ref<string | null>(null);
const usernameError = ref<string | null>(null);
const accountFeedback = ref<FeedbackMessage | null>(null);
const preferencesFeedback = ref<FeedbackMessage | null>(null);
const logoutError = ref<string | null>(null);
const isHydrating = ref(true);

const currentUser = computed(() => session.user.value);
const isAuthenticated = computed(() => session.isAuthenticated.value);
const isUploadingAvatar = computed(() => uploadImageOp.isLoading.value);
const isSavingAccount = computed(() => activeTab.value === 'account' && patchUsersMeOp.isLoading.value);
const resolvedAvatarPreview = computed(
  () => avatarPreviewDataUrl.value ?? resolveAssetUrl(pendingAvatarUrl.value),
);
const resolvedHeaderAvatar = computed(() => resolveAssetUrl(currentUser.value?.profile_picture));
const headerTitle = computed(() => currentUser.value?.username ?? 'Perfil');
const headerSubtitle = computed(() => currentUser.value?.active_plan?.plan_name ?? null);
const contentLabel = computed(() =>
  activeTab.value === 'preferences' ? 'Preferencias' : 'Dados da Conta',
);

function syncFormFromUser(user: PublicUserDto | UserWithActivePlanDto): void {
  username.value = user.username;
  email.value = user.email;
  pendingAvatarUrl.value = user.profile_picture;
  avatarPreviewDataUrl.value = null;
  avatarUploadError.value = null;

  const serverTheme = user.preferences['theme'];
  if (isThemePreference(serverTheme)) {
    setThemePreference(serverTheme);
  }
}

watch(
  () => props.initialTab,
  (nextTab) => {
    if (nextTab) {
      activeTab.value = nextTab;
    }
  },
);

watch(
  () => [route.path, route.meta.tab, route.meta.profileTab] as const,
  () => {
    const nextTab = resolveTabFromRoute();
    if (nextTab) {
      activeTab.value = nextTab;
    }
  },
);

watch(username, () => {
  if (usernameError.value) {
    usernameError.value = null;
  }
  if (accountFeedback.value) {
    accountFeedback.value = null;
  }
});

async function hydrateAccount(): Promise<void> {
  isHydrating.value = true;
  try {
    const user = await getUsersMeOp.execute();
    syncFormFromUser(user);
  } catch {
    if (currentUser.value) {
      syncFormFromUser(currentUser.value);
    }
  } finally {
    isHydrating.value = false;
  }
}

onMounted(() => {
  if (currentUser.value) {
    syncFormFromUser(currentUser.value);
  }
  void hydrateAccount();
});

async function handleAvatarFileSelected(file: File): Promise<void> {
  avatarUploadError.value = null;
  accountFeedback.value = null;
  try {
    const uploaded = await uploadImageOp.execute(file);
    pendingAvatarUrl.value = uploaded.url;
  } catch (error: unknown) {
    avatarPreviewDataUrl.value = null;
    avatarUploadError.value = isApiClientError(error)
      ? error.message
      : 'Não foi possível enviar a imagem.';
  }
}

function handleAvatarDataUrl(dataUrl: string): void {
  avatarPreviewDataUrl.value = dataUrl;
  avatarUploadError.value = null;
  accountFeedback.value = null;
}

async function handleSaveAccount(): Promise<void> {
  if (!isAuthenticated.value || isSavingAccount.value || isUploadingAvatar.value) {
    return;
  }

  const trimmedUsername = username.value.trim();
  if (!trimmedUsername) {
    usernameError.value = 'Informe um nome de usuário válido.';
    return;
  }

  usernameError.value = null;
  accountFeedback.value = null;

  try {
    const updated = await patchUsersMeOp.execute({
      username: trimmedUsername,
      profile_picture: pendingAvatarUrl.value,
    });
    username.value = updated.username;
    email.value = updated.email;
    pendingAvatarUrl.value = updated.profile_picture;
    avatarPreviewDataUrl.value = null;
    accountFeedback.value = {
      tone: 'success',
      message: 'Dados da conta atualizados com sucesso.',
    };
  } catch (error: unknown) {
    accountFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível atualizar os dados da conta.',
    };
  }
}

async function handleThemeSelect(theme: ThemePreference): Promise<void> {
  setThemePreference(theme);
  preferencesFeedback.value = null;

  if (!isAuthenticated.value || !currentUser.value) {
    return;
  }

  try {
    await patchUsersMeOp.execute({
      preferences: {
        ...currentUser.value.preferences,
        theme,
      },
    });
    preferencesFeedback.value = {
      tone: 'success',
      message: 'Preferência de tema salva.',
    };
  } catch (error: unknown) {
    preferencesFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível salvar a preferência de tema.',
    };
  }
}

async function handleLogout(): Promise<void> {
  if (logoutOp.isLoading.value) {
    return;
  }

  logoutError.value = null;

  try {
    await logoutOp.execute();
    await router.push('/cursos');
  } catch (error: unknown) {
    logoutError.value = isApiClientError(error)
      ? error.message
      : 'Não foi possível encerrar a sessão.';
  }
}

function handleSideTabSelect(id: string): void {
  if (id === 'logout') {
    void handleLogout();
    return;
  }

  if (!isProfileTab(id)) {
    return;
  }

  activeTab.value = id;
  const targetPath = id === 'preferences' ? '/perfil/preferencias' : '/perfil/conta';
  if (route.path !== targetPath && router.resolve(targetPath).matched.length > 0) {
    void router.push(targetPath);
  }
}

function goToLogin(): void {
  void router.push('/entrar');
}
</script>

<template>
  <div class="p-profile">
    <AppHeader
      :title="headerTitle"
      :subtitle="headerSubtitle"
      active-route="profile"
      :avatar-src="resolvedHeaderAvatar"
      :username="currentUser?.username ?? null"
      :is-authenticated="isAuthenticated"
    />

    <main class="p-profile__layout">
      <aside class="p-profile__sidebar">
        <ProfileSideTabs
          :items="SIDE_TAB_ITEMS"
          :active-id="activeTab"
          @select="handleSideTabSelect"
        />

        <p
          v-if="logoutError"
          class="p-profile__feedback p-profile__feedback--error"
          role="alert"
        >
          {{ logoutError }}
        </p>
      </aside>

      <section class="p-profile__content" :aria-label="contentLabel">
        <div v-if="activeTab === 'account' && isHydrating && !isAuthenticated" class="p-profile__state-card">
          <p class="p-profile__state-text">Carregando dados da conta...</p>
        </div>

        <div
          v-else-if="activeTab === 'account' && !isAuthenticated"
          class="p-profile__state-card p-profile__auth-prompt"
        >
          <HeadingText as="h1" size="heading" weight="bold" class="p-profile__title">
            Dados da Conta
          </HeadingText>
          <p class="p-profile__state-text">
            Você precisa entrar na sua conta para gerenciar seus dados de perfil.
          </p>
          <BaseButton
            variant="primary"
            label="Entrar"
            class="p-profile__login-cta"
            @click="goToLogin"
          />
        </div>

        <form
          v-else-if="activeTab === 'account'"
          class="p-profile__panel p-profile__account-form"
          @submit.prevent="handleSaveAccount"
        >
          <HeadingText as="h1" size="heading" weight="bold" class="p-profile__title">
            Dados da Conta
          </HeadingText>

          <div class="p-profile__avatar-field">
            <AvatarDropzone
              :preview-url="resolvedAvatarPreview"
              :loading="isSavingAccount || isUploadingAvatar"
              :error-message="avatarUploadError"
              @file-selected="handleAvatarFileSelected"
              @data-url-ready="handleAvatarDataUrl"
            />
          </div>

          <div class="p-profile__fields">
            <BaseInput
              id="profile-username"
              v-model="username"
              label="username"
              placeholder="username"
              :error="usernameError"
              :disabled="isSavingAccount"
            />

            <BaseInput
              id="profile-email"
              v-model="email"
              label="email"
              type="email"
              :disabled="true"
            />
          </div>

          <p
            v-if="accountFeedback"
            class="p-profile__feedback"
            :class="`p-profile__feedback--${accountFeedback.tone}`"
            :role="accountFeedback.tone === 'error' ? 'alert' : 'status'"
          >
            {{ accountFeedback.message }}
          </p>

          <div class="p-profile__actions">
            <BaseButton
              type="submit"
              variant="primary"
              label="atualizar"
              :loading="isSavingAccount"
              :disabled="isUploadingAvatar"
              class="p-profile__submit"
            />
          </div>
        </form>

        <div v-else class="p-profile__panel p-profile__preferences">
          <HeadingText as="h1" size="heading" weight="bold" class="p-profile__title">
            Preferencias
          </HeadingText>

          <div class="p-profile__theme-section">
            <HeadingText
              as="h2"
              size="lead"
              weight="medium"
              tone="secondary"
              class="p-profile__subtitle"
            >
              tema
            </HeadingText>

            <div class="p-profile__theme-options" role="group" aria-label="tema">
              <ThemeOptionPill
                v-for="option in THEME_OPTIONS"
                :key="option.theme"
                :theme="option.theme"
                :label="option.label"
                :active="themePreference === option.theme"
                @select="handleThemeSelect"
              />
            </div>
          </div>

          <p
            v-if="preferencesFeedback"
            class="p-profile__feedback"
            :class="`p-profile__feedback--${preferencesFeedback.tone}`"
            :role="preferencesFeedback.tone === 'error' ? 'alert' : 'status'"
          >
            {{ preferencesFeedback.message }}
          </p>
        </div>
      </section>
    </main>
  </div>
</template>

<style scoped>
.p-profile {
  --profile-max-width: 1360px;
  --profile-sidebar-width: 200px;
  --profile-content-max-width: 640px;

  display: flex;
  flex-direction: column;
  gap: var(--space-section);
  min-height: 100vh;
  padding: var(--space-card) var(--space-section) var(--space-section);
  background-color: var(--surface-canvas);
  color: var(--text-primary);
}

.p-profile__layout {
  display: grid;
  grid-template-columns: var(--profile-sidebar-width) minmax(0, 1fr);
  align-items: start;
  gap: var(--space-section);
  width: 100%;
  max-width: var(--profile-max-width);
  margin-inline: auto;
}

.p-profile__sidebar {
  display: flex;
  flex-direction: column;
  gap: var(--space-element);
}

.p-profile__content {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: var(--profile-content-max-width);
}

.p-profile__panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
}

.p-profile__avatar-field {
  width: 100%;
}

.p-profile__fields {
  display: flex;
  flex-direction: column;
  gap: var(--space-control);
}

.p-profile__actions {
  display: flex;
  align-items: center;
  justify-content: flex-start;
}

.p-profile__theme-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-control);
}

.p-profile__theme-options {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-element);
}

.p-profile__state-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-control);
  padding: var(--space-card);
  border: var(--border-width-subtle) solid var(--border-subtle);
  border-radius: var(--radius-card);
  background-color: var(--surface-muted);
}

.p-profile__state-text {
  color: var(--text-secondary);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  font-weight: 400;
  line-height: var(--p-line-height-normal);
}

.p-profile__feedback {
  padding: var(--space-element) var(--space-control);
  border-radius: var(--radius-chip);
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  line-height: var(--p-line-height-snug);
}

.p-profile__feedback--success {
  background-color: var(--accent-soft);
  color: var(--text-accent);
}

.p-profile__feedback--error {
  background-color: var(--status-hard-bg);
  color: var(--status-danger);
}

@media (max-width: 768px) {
  .p-profile {
    gap: var(--space-card);
    padding: var(--space-control);
  }

  .p-profile__layout {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-card);
  }
}
</style>
