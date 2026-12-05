<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import BaseButton from '@/components/atoms/BaseButton.vue';
import BaseInput from '@/components/atoms/BaseInput.vue';
import HeadingText from '@/components/atoms/HeadingText.vue';
import AppHeader from '@/components/molecules/AppHeader.vue';
import ContentSwitch, { type ContentSwitchOption } from '@/components/molecules/ContentSwitch.vue';
import {
  useAuthSession,
  usePostAuthLogin,
  usePostAuthRegister,
} from '@/composables/api';
import { isApiClientError } from '@/types/api';

type AuthMode = 'login' | 'register';

const AUTH_SWITCH_OPTIONS: readonly [ContentSwitchOption, ContentSwitchOption] = [
  { value: 'login', label: 'entrar' },
  { value: 'register', label: 'criar conta' },
];

const route = useRoute();
const router = useRouter();
const session = useAuthSession();
const loginOp = usePostAuthLogin();
const registerOp = usePostAuthRegister();

const mode = ref<AuthMode>('login');
const email = ref('');
const username = ref('');
const password = ref('');
const feedbackError = ref<string | null>(null);

const isSubmitting = computed(() =>
  mode.value === 'login' ? loginOp.isLoading.value : registerOp.isLoading.value,
);

const headerTitle = computed(() =>
  session.user.value?.username.trim() ? session.user.value.username : 'Plataforma de Cursos',
);

const headerSubtitle = computed(() =>
  session.user.value?.active_plan?.plan_name ?? 'Acesso à plataforma',
);

function resolveRedirectTarget(): string {
  const redirect = route.query.redirect;
  if (typeof redirect === 'string' && redirect.startsWith('/')) {
    return redirect;
  }
  return '/cursos';
}

function selectMode(nextMode: string): void {
  mode.value = nextMode === 'register' ? 'register' : 'login';
  feedbackError.value = null;
}

async function handleSubmit(): Promise<void> {
  feedbackError.value = null;

  try {
    if (mode.value === 'login') {
      await loginOp.execute({
        email: email.value.trim(),
        password: password.value,
      });
    } else {
      await registerOp.execute({
        email: email.value.trim(),
        username: username.value.trim(),
        password: password.value,
      });
    }
    await router.push(resolveRedirectTarget());
  } catch (err: unknown) {
    if (isApiClientError(err)) {
      feedbackError.value = err.message;
      return;
    }
    feedbackError.value = 'Não foi possível concluir a autenticação.';
  }
}
</script>

<template>
  <div class="p-access">
    <div class="p-access__container">
      <AppHeader
        :title="headerTitle"
        :subtitle="headerSubtitle"
        :avatar-src="session.user.value?.profile_picture ?? null"
        :username="session.user.value?.username ?? null"
        :is-authenticated="session.isAuthenticated.value"
      />

      <main class="p-access__main">
        <section class="p-access__card">
          <div class="p-access__switch">
            <ContentSwitch
              :model-value="mode"
              :options="AUTH_SWITCH_OPTIONS"
              aria-label="Modo de acesso"
              @update:model-value="selectMode"
            />
          </div>

          <HeadingText as="h1" size="title" weight="medium">
            {{ mode === 'login' ? 'Entrar na conta' : 'Criar nova conta' }}
          </HeadingText>

          <p class="p-access__hint">
            Acesse sua conta ou crie um cadastro para acompanhar os cursos da plataforma.
          </p>

          <form class="p-access__form" @submit.prevent="handleSubmit">
            <BaseInput
              v-if="mode === 'register'"
              v-model="username"
              label="username"
              placeholder="seu_usuario"
              :disabled="isSubmitting"
            />

            <BaseInput
              v-model="email"
              type="email"
              label="email"
              placeholder="voce@exemplo.com"
              :disabled="isSubmitting"
            />

            <BaseInput
              v-model="password"
              type="password"
              label="senha"
              placeholder="mínimo 8 caracteres"
              :disabled="isSubmitting"
            />

            <p v-if="feedbackError" class="p-access__error" role="alert">
              {{ feedbackError }}
            </p>

            <div class="p-access__actions">
              <BaseButton
                type="submit"
                variant="primary"
                :label="mode === 'login' ? 'entrar' : 'cadastrar'"
                :loading="isSubmitting"
              />
            </div>
          </form>
        </section>
      </main>
    </div>
  </div>
</template>

<style scoped>
.p-access {
  min-height: 100vh;
  background-color: var(--surface-canvas);
  padding: var(--space-card);
}

.p-access__container {
  max-width: 1360px;
  margin-inline: auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-section);
}

.p-access__main {
  display: flex;
  justify-content: center;
  padding-block: var(--space-card);
}

.p-access__card {
  width: 100%;
  max-width: 480px;
  background-color: var(--surface-canvas);
  border: var(--border-width-subtle) solid var(--border-subtle);
  border-radius: var(--radius-card);
  padding: var(--space-feature);
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
}

.p-access__switch {
  align-self: flex-start;
}

.p-access__hint {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--text-size-caption);
  line-height: 1.5;
}

.p-access__form {
  display: flex;
  flex-direction: column;
  gap: var(--space-control);
}

.p-access__error {
  margin: 0;
  color: var(--status-danger);
  font-size: var(--text-size-caption);
}

.p-access__actions {
  display: flex;
  justify-content: flex-start;
  padding-top: var(--space-compact);
}
</style>
