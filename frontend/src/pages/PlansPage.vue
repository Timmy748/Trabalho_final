<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import BaseButton from '@/components/atoms/BaseButton.vue';
import HeadingText from '@/components/atoms/HeadingText.vue';
import AppHeader from '@/components/molecules/AppHeader.vue';
import FaqAccordionItem from '@/components/molecules/FaqAccordionItem.vue';
import PlanCard, { type PlanFeature } from '@/components/molecules/PlanCard.vue';
import { useGetPlans, usePostPlanSubscribe } from '@/composables/api/plans';
import { useAuthSession } from '@/composables/api/useAuthSession';
import { isApiClientError, type PlanDto } from '@/types/api';
import { formatCurrencyBRL } from '@/utils/formatters';

interface OrderedPlanItem {
  readonly plan: PlanDto;
  readonly featured: boolean;
  readonly features: readonly PlanFeature[];
}

interface FaqEntry {
  readonly id: string;
  readonly question: string;
  readonly answer: string;
}

const BASIC_FEATURES: readonly PlanFeature[] = [
  { icon: 'courses', text: 'Acesso a Todos os Cursos' },
  { icon: 'support', text: 'Suporte' },
];

const INTERMEDIATE_FEATURES: readonly PlanFeature[] = [
  { icon: 'courses', text: 'Acesso a Todos os Cursos' },
  { icon: 'support', text: 'Suporte' },
  { icon: 'download', text: 'Download das aulas' },
];

const VITALICIO_FEATURES: readonly PlanFeature[] = [
  { icon: 'verified', text: 'Acesso Vitalício Ilimitado' },
  { icon: 'courses', text: 'Acesso a Todos os Cursos' },
  { icon: 'support', text: 'Suporte' },
  { icon: 'download', text: 'Download das aulas' },
];

const FAQ_ENTRIES: readonly FaqEntry[] = [
  {
    id: 'activation',
    question: 'Como funciona a ativação do meu plano?',
    answer:
      'Após escolher o plano desejado, a ativação é realizada pela administração da plataforma. Assim que confirmada, os cursos incluídos são liberados automaticamente no seu perfil.',
  },
  {
    id: 'tiers',
    question: 'Qual é a diferença entre os planos Basico, Intermediario e Vitalício?',
    answer:
      'Todos os planos oferecem acesso aos cursos e suporte. O plano Intermediario inclui download das aulas, e o plano Vitalício garante acesso ilimitado sem renovação.',
  },
  {
    id: 'free-lessons',
    question: 'Posso assistir a aulas antes de assinar um plano?',
    answer:
      'Sim. As aulas marcadas como gratuitas ficam abertas no catálogo de cursos para que você conheça a metodologia antes de escolher um plano.',
  },
  {
    id: 'upgrade',
    question: 'Posso alterar meu plano depois da contratação?',
    answer:
      'Sim. A qualquer momento você pode solicitar a mudança de plano com a equipe de suporte, mantendo todo o progresso registrado nas suas aulas.',
  },
];

function normalizePlanName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function getNonFeaturedFeatures(
  plan: PlanDto,
  fallbackTier: 'basic' | 'intermediate',
): readonly PlanFeature[] {
  const normalized = normalizePlanName(plan.name);
  if (normalized.includes('basico')) {
    return BASIC_FEATURES;
  }
  if (normalized.includes('intermediario')) {
    return INTERMEDIATE_FEATURES;
  }
  return fallbackTier === 'basic' ? BASIC_FEATURES : INTERMEDIATE_FEATURES;
}

function pickFeaturedPlan(plans: readonly PlanDto[]): PlanDto {
  const vitalicio = plans.find((plan) => normalizePlanName(plan.name).includes('vitalicio'));
  if (vitalicio) {
    return vitalicio;
  }
  const sortedByValueDesc = [...plans].sort((a, b) => {
    if (b.value !== a.value) {
      return b.value - a.value;
    }
    return a.id - b.id;
  });
  return sortedByValueDesc[0] as PlanDto;
}

function sortRemainingPlans(plans: readonly PlanDto[]): readonly PlanDto[] {
  return [...plans].sort((a, b) => {
    if (a.value !== b.value) {
      return a.value - b.value;
    }
    const aName = normalizePlanName(a.name);
    const bName = normalizePlanName(b.name);
    if (aName.includes('basico') && !bName.includes('basico')) {
      return -1;
    }
    if (bName.includes('basico') && !aName.includes('basico')) {
      return 1;
    }
    return a.id - b.id;
  });
}

function buildOrderedPlans(plans: readonly PlanDto[]): readonly OrderedPlanItem[] {
  if (plans.length === 0) {
    return [];
  }

  if (plans.length === 1) {
    const only = plans[0];
    if (!only) {
      return [];
    }
    return [
      {
        plan: only,
        featured: true,
        features: VITALICIO_FEATURES,
      },
    ];
  }

  const featuredPlan = pickFeaturedPlan(plans);
  const remaining = sortRemainingPlans(plans.filter((plan) => plan.id !== featuredPlan.id));

  if (plans.length === 2) {
    const companion = remaining[0];
    if (!companion) {
      return [
        {
          plan: featuredPlan,
          featured: true,
          features: VITALICIO_FEATURES,
        },
      ];
    }
    return [
      {
        plan: companion,
        featured: false,
        features: getNonFeaturedFeatures(companion, 'basic'),
      },
      {
        plan: featuredPlan,
        featured: true,
        features: VITALICIO_FEATURES,
      },
    ];
  }

  const leftPlan = remaining[0];
  const rightPlan = remaining[1];
  const extraPlans = remaining.slice(2);
  const ordered: OrderedPlanItem[] = [];

  if (leftPlan) {
    ordered.push({
      plan: leftPlan,
      featured: false,
      features: getNonFeaturedFeatures(leftPlan, 'basic'),
    });
  }

  ordered.push({
    plan: featuredPlan,
    featured: true,
    features: VITALICIO_FEATURES,
  });

  if (rightPlan) {
    ordered.push({
      plan: rightPlan,
      featured: false,
      features: getNonFeaturedFeatures(rightPlan, 'intermediate'),
    });
  }

  for (const extraPlan of extraPlans) {
    ordered.push({
      plan: extraPlan,
      featured: false,
      features: getNonFeaturedFeatures(extraPlan, 'intermediate'),
    });
  }

  return ordered;
}

const router = useRouter();
const { user, isAuthenticated } = useAuthSession();
const getPlans = useGetPlans();
const postPlanSubscribe = usePostPlanSubscribe();

const feedbackPlan = ref<PlanDto | null>(null);
const subscribingPlanId = ref<number | null>(null);
const subscribeError = ref<string | null>(null);

const headerTitle = computed(() => user.value?.username ?? 'Planos');
const headerSubtitle = computed(() => user.value?.active_plan?.plan_name ?? null);
const orderedPlans = computed(() => buildOrderedPlans(getPlans.data.value ?? []));
const isLoading = computed(() => getPlans.isLoading.value);
const hasError = computed(() => getPlans.status.value === 'error');
const errorMessage = computed(
  () => getPlans.error.value?.message ?? 'Não foi possível carregar os planos.',
);
const isEmpty = computed(
  () => getPlans.status.value === 'success' && orderedPlans.value.length === 0,
);
const gridModifiers = computed(() => ({
  'p-plans__grid--single': orderedPlans.value.length === 1,
  'p-plans__grid--pair': orderedPlans.value.length === 2,
}));

function isActivePlan(planId: number): boolean {
  return user.value?.active_plan?.plan_id === planId;
}

async function loadPlans(): Promise<void> {
  try {
    await getPlans.execute();
  } catch {
    return;
  }
}

async function handleSubscribe(plan: PlanDto): Promise<void> {
  if (!isAuthenticated.value) {
    await router.push('/entrar');
    return;
  }
  if (isActivePlan(plan.id) || subscribingPlanId.value !== null) {
    return;
  }
  subscribingPlanId.value = plan.id;
  subscribeError.value = null;
  feedbackPlan.value = null;
  try {
    await postPlanSubscribe.execute(plan.id);
    feedbackPlan.value = plan;
  } catch (error: unknown) {
    subscribeError.value = isApiClientError(error)
      ? error.message
      : 'Não foi possível assinar o plano.';
  } finally {
    subscribingPlanId.value = null;
  }
}

function dismissFeedback(): void {
  feedbackPlan.value = null;
  subscribeError.value = null;
}

onMounted(() => {
  void loadPlans();
});
</script>

<template>
  <div class="p-plans">
    <div class="p-plans__container">
      <AppHeader
        :title="headerTitle"
        :subtitle="headerSubtitle"
        active-route="plans"
        :avatar-src="user?.profile_picture ?? null"
        :username="user?.username ?? null"
        :is-authenticated="isAuthenticated"
      />

      <main class="p-plans__main">
        <HeadingText
          as="h1"
          size="heading"
          weight="medium"
          tone="primary"
          class="p-plans__heading"
        >
          planos
        </HeadingText>

        <section
          v-if="subscribeError"
          class="p-plans__feedback p-plans__feedback--error"
          role="alert"
        >
          <div class="p-plans__feedback-content">
            <HeadingText
              as="h2"
              size="lead"
              weight="medium"
              tone="primary"
              class="p-plans__feedback-title"
            >
              Não foi possível concluir a assinatura
            </HeadingText>
            <p class="p-plans__feedback-text">
              {{ subscribeError }}
            </p>
          </div>

          <BaseButton
            variant="ghost"
            label="fechar"
            class="p-plans__feedback-close"
            @click="dismissFeedback"
          />
        </section>

        <section
          v-else-if="feedbackPlan"
          class="p-plans__feedback"
          role="status"
          aria-live="polite"
        >
          <div class="p-plans__feedback-content">
            <HeadingText
              as="h2"
              size="lead"
              weight="medium"
              tone="primary"
              class="p-plans__feedback-title"
            >
              Plano {{ feedbackPlan.name }} ativado
            </HeadingText>
            <p class="p-plans__feedback-text">
              Sua assinatura do plano {{ feedbackPlan.name }} ({{ formatCurrencyBRL(feedbackPlan.value) }})
              foi confirmada para {{ user?.email ?? 'sua conta' }} e já está ativa.
            </p>
          </div>

          <BaseButton
            variant="ghost"
            label="fechar"
            class="p-plans__feedback-close"
            @click="dismissFeedback"
          />
        </section>

        <section class="p-plans__catalog" aria-label="Planos disponíveis">
          <div
            v-if="isLoading"
            class="p-plans__state p-plans__state--loading"
            role="status"
            aria-busy="true"
            aria-live="polite"
          >
            <p class="p-plans__state-message">Carregando planos...</p>
            <div class="p-plans__skeleton-grid" aria-hidden="true">
              <div class="p-plans__skeleton-card" />
              <div class="p-plans__skeleton-card p-plans__skeleton-card--featured" />
              <div class="p-plans__skeleton-card" />
            </div>
          </div>

          <div
            v-else-if="hasError"
            class="p-plans__state p-plans__state--error"
            role="alert"
          >
            <p class="p-plans__state-title">Não foi possível carregar os planos.</p>
            <p class="p-plans__state-message">{{ errorMessage }}</p>
            <BaseButton
              variant="primary"
              label="Tentar novamente"
              class="p-plans__retry"
              @click="loadPlans"
            />
          </div>

          <div
            v-else-if="isEmpty"
            class="p-plans__state p-plans__state--empty"
          >
            <p class="p-plans__state-message">Nenhum plano disponível no momento.</p>
          </div>

          <div v-else class="p-plans__grid" :class="gridModifiers">
            <div
              v-for="item in orderedPlans"
              :key="item.plan.id"
              class="p-plans__card-slot"
              :class="{
                'p-plans__card-slot--featured': item.featured,
                'p-plans__card-slot--active': isActivePlan(item.plan.id),
              }"
            >
              <span
                v-if="isActivePlan(item.plan.id)"
                class="p-plans__active-badge"
              >
                Plano atual
              </span>

              <PlanCard
                :name="item.plan.name"
                :value="item.plan.value"
                :features="item.features"
                :featured="item.featured"
                :active-plan="isActivePlan(item.plan.id)"
                :cta-label="isActivePlan(item.plan.id) ? 'plano atual' : 'assinar'"
                :loading="subscribingPlanId === item.plan.id"
                :disabled="isActivePlan(item.plan.id) || (subscribingPlanId !== null && subscribingPlanId !== item.plan.id)"
                class="p-plans__card"
                :class="{ 'p-plans__card--featured': item.featured }"
                @subscribe="handleSubscribe(item.plan)"
              />
            </div>
          </div>
        </section>

        <section class="p-plans__faq" aria-labelledby="plans-faq-heading">
          <HeadingText
            id="plans-faq-heading"
            as="h2"
            size="heading"
            weight="medium"
            tone="primary"
            class="p-plans__faq-heading"
          >
            Perguntas Frequentes
          </HeadingText>

          <div class="p-plans__faq-list">
            <FaqAccordionItem
              v-for="entry in FAQ_ENTRIES"
              :key="entry.id"
              :question="entry.question"
              :answer="entry.answer"
              class="p-plans__faq-item"
            />
          </div>
        </section>
      </main>
    </div>
  </div>
</template>

<style scoped>
.p-plans {
  min-height: 100vh;
  padding-bottom: 160px;
  background-color: var(--surface-canvas);
  color: var(--text-primary);
}

.p-plans__container {
  width: 100%;
  max-width: 1440px;
  margin-inline: auto;
  padding: var(--space-feature) var(--space-section);
}

.p-plans__main {
  display: flex;
  flex-direction: column;
  align-items: stretch;
}

.p-plans__heading {
  margin-top: var(--space-card);
  text-align: center;
}

.p-plans__feedback {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-control);
  width: 100%;
  max-width: 960px;
  margin-top: var(--space-card);
  margin-inline: auto;
  padding: var(--space-control) var(--space-card);
  border: var(--border-width-subtle) solid var(--accent-primary);
  border-radius: var(--radius-card);
  background-color: var(--accent-soft);
  color: var(--text-primary);
}

.p-plans__feedback--error {
  border-color: var(--status-danger);
  background-color: var(--status-hard-bg);
}

.p-plans__feedback-content {
  display: flex;
  flex-direction: column;
  gap: var(--space-compact);
}

.p-plans__feedback-text {
  font-size: var(--text-size-body);
  line-height: var(--p-line-height-normal);
  color: var(--text-primary);
}

.p-plans__feedback-close {
  flex-shrink: 0;
}

.p-plans__catalog {
  margin-top: var(--space-feature);
}

.p-plans__grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 20px;
  width: 100%;
  max-width: 480px;
  margin-inline: auto;
}

.p-plans__card-slot {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.p-plans__card {
  width: 100%;
}

.p-plans__active-badge {
  position: absolute;
  top: var(--space-control);
  right: var(--space-control);
  z-index: 1;
  padding: var(--space-tight) var(--space-element);
  border-radius: var(--radius-control);
  background-color: var(--accent-primary);
  color: var(--text-on-accent);
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  line-height: var(--p-line-height-tight);
}

.p-plans__state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-control);
  width: 100%;
  max-width: 960px;
  margin-inline: auto;
  padding: var(--space-feature);
  border: var(--border-width-subtle) solid var(--border-subtle);
  border-radius: var(--radius-card);
  background-color: var(--surface-subtle);
  text-align: center;
}

.p-plans__state--loading {
  max-width: 1240px;
  padding: 0;
  border: none;
  background-color: transparent;
}

.p-plans__state--error {
  border-color: var(--status-hard-fg);
  background-color: var(--status-hard-bg);
}

.p-plans__state-title {
  font-size: var(--text-size-lead);
  font-weight: 500;
  color: var(--text-primary);
}

.p-plans__state-message {
  font-size: var(--text-size-body);
  color: var(--text-secondary);
}

.p-plans__state--error .p-plans__state-title,
.p-plans__state--error .p-plans__state-message {
  color: var(--status-hard-fg);
}

.p-plans__skeleton-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 20px;
  width: 100%;
}

.p-plans__skeleton-card {
  height: 345px;
  border-radius: var(--radius-card);
  background-color: var(--surface-muted);
  opacity: 0.7;
}

.p-plans__skeleton-card--featured {
  height: 440px;
}

.p-plans__faq {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-feature);
  margin-top: 72px;
}

.p-plans__faq-heading {
  text-align: center;
}

.p-plans__faq-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-element);
  width: 100%;
  max-width: 960px;
}

@media (min-width: 1024px) {
  .p-plans__grid {
    max-width: 1240px;
    grid-template-columns: minmax(0, 360px) minmax(0, 480px) minmax(0, 360px);
    justify-content: center;
    align-items: end;
  }

  .p-plans__grid--single {
    grid-template-columns: minmax(0, 480px);
  }

  .p-plans__grid--pair {
    grid-template-columns: minmax(0, 360px) minmax(0, 480px);
  }

  .p-plans__card--featured {
    min-height: 560px;
  }

  .p-plans__skeleton-grid {
    grid-template-columns: minmax(0, 360px) minmax(0, 480px) minmax(0, 360px);
    align-items: end;
  }

  .p-plans__skeleton-card--featured {
    height: 560px;
  }
}

@media (max-width: 640px) {
  .p-plans__container {
    padding: var(--space-control);
  }

  .p-plans__feedback {
    flex-direction: column;
  }

  .p-plans__faq {
    margin-top: var(--space-section);
  }
}
</style>
