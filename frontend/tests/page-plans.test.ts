import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AppHeader from '@/components/molecules/AppHeader.vue';
import FaqAccordionItem from '@/components/molecules/FaqAccordionItem.vue';
import PlanCard from '@/components/molecules/PlanCard.vue';
import { useAuthSession } from '@/composables/api/useAuthSession';
import PlansPage from '@/pages/PlansPage.vue';
import type { PlanDto, UserWithActivePlanDto } from '@/types/api';

const SAMPLE_PLANS: readonly PlanDto[] = [
  {
    id: 3,
    name: 'Vitalício',
    value: 1997.99,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 2,
    name: 'Intermediario',
    value: 997.99,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 1,
    name: 'Basico',
    value: 497.99,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

function makeUser(activePlanId: number | null = null, activePlanName = 'Intermediario'): UserWithActivePlanDto {
  return {
    id: 10,
    email: 'ada@example.com',
    username: 'Ada Lovelace',
    profile_picture: null,
    preferences: {},
    role: 'student',
    active: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    active_plan:
      activePlanId === null
        ? null
        : {
            id: 55,
            user_id: 10,
            plan_id: activePlanId,
            plan_name: activePlanName,
            payment_value: 997.99,
            created_at: '2026-01-01T00:00:00Z',
            expires_at: '2027-01-01T00:00:00Z',
          },
  };
}

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', redirect: '/cursos' },
      { path: '/cursos', component: { template: '<div />' } },
      { path: '/planos', component: { template: '<div />' } },
      { path: '/entrar', component: { template: '<div />' } },
      { path: '/perfil/conta', component: { template: '<div />' } },
    ],
  });
}

async function mountPlansPage() {
  const router = createTestRouter();
  await router.push('/planos');
  await router.isReady();
  const wrapper = mount(PlansPage, {
    global: {
      plugins: [router],
    },
  });
  await flushPromises();
  return { wrapper, router };
}

describe('PlansPage', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    useAuthSession().clearSession();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    useAuthSession().clearSession();
  });

  it('fetches plans, orders tiers with featured Vitalício centered, and maps benefit rows', async () => {
    fetchMock.mockResolvedValueOnce(makeJsonResponse(SAMPLE_PLANS));

    const { wrapper } = await mountPlansPage();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://localhost:3000/plans');

    const header = wrapper.getComponent(AppHeader);
    expect(header.props('activeRoute')).toBe('plans');

    const heading = wrapper.get('h1.p-plans__heading');
    expect(heading.text()).toBe('planos');
    expect(heading.classes()).toContain('c-heading--size-heading');
    expect(heading.classes()).toContain('c-heading--weight-medium');

    const cards = wrapper.findAllComponents(PlanCard);
    expect(cards).toHaveLength(3);

    expect(cards[0]?.props('name')).toBe('Basico');
    expect(cards[0]?.props('featured')).toBe(false);
    expect(cards[0]?.classes()).toContain('is-default');
    expect(cards[0]?.props('features')).toEqual([
      { icon: 'courses', text: 'Acesso a Todos os Cursos' },
      { icon: 'support', text: 'Suporte' },
    ]);
    expect(cards[0]?.get('.c-plan-card__price').text()).toBe('497,99');

    expect(cards[1]?.props('name')).toBe('Vitalício');
    expect(cards[1]?.props('featured')).toBe(true);
    expect(cards[1]?.classes()).toContain('is-featured');
    expect(cards[1]?.props('features')).toEqual([
      { icon: 'verified', text: 'Acesso Vitalício Ilimitado' },
      { icon: 'courses', text: 'Acesso a Todos os Cursos' },
      { icon: 'support', text: 'Suporte' },
      { icon: 'download', text: 'Download das aulas' },
    ]);
    expect(cards[1]?.get('.c-plan-card__price').text()).toBe('1.997,99');

    expect(cards[2]?.props('name')).toBe('Intermediario');
    expect(cards[2]?.props('featured')).toBe(false);
    expect(cards[2]?.classes()).toContain('is-default');
    expect(cards[2]?.props('features')).toEqual([
      { icon: 'courses', text: 'Acesso a Todos os Cursos' },
      { icon: 'support', text: 'Suporte' },
      { icon: 'download', text: 'Download das aulas' },
    ]);
    expect(cards[2]?.get('.c-plan-card__price').text()).toBe('997,99');
  });

  it('highlights highest-value tier when no plan is named Vitalício', async () => {
    const customPlans: readonly PlanDto[] = [
      {
        id: 11,
        name: 'Starter',
        value: 199,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 12,
        name: 'Pro',
        value: 899,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 13,
        name: 'Plus',
        value: 499,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ];
    fetchMock.mockResolvedValueOnce(makeJsonResponse(customPlans));

    const { wrapper } = await mountPlansPage();
    const cards = wrapper.findAllComponents(PlanCard);
    expect(cards.map((card) => card.props('name'))).toEqual(['Starter', 'Pro', 'Plus']);
    expect(cards[1]?.props('featured')).toBe(true);
    expect(cards[0]?.props('featured')).toBe(false);
    expect(cards[2]?.props('featured')).toBe(false);
  });

  it('shows active plan badge and disables subscribe button on user active plan', async () => {
    useAuthSession().setSessionUser(makeUser(2, 'Intermediario'));
    fetchMock.mockResolvedValueOnce(makeJsonResponse(SAMPLE_PLANS));

    const { wrapper } = await mountPlansPage();

    const header = wrapper.getComponent(AppHeader);
    expect(header.props('title')).toBe('Ada Lovelace');
    expect(header.props('subtitle')).toBe('Intermediario');
    expect(header.props('isAuthenticated')).toBe(true);

    const badges = wrapper.findAll('.p-plans__active-badge');
    expect(badges).toHaveLength(1);
    expect(badges[0]?.text()).toBe('Plano atual');

    const slots = wrapper.findAll('.p-plans__card-slot');
    expect(slots[0]?.classes()).not.toContain('p-plans__card-slot--active');
    expect(slots[1]?.classes()).not.toContain('p-plans__card-slot--active');
    expect(slots[2]?.classes()).toContain('p-plans__card-slot--active');
    expect(slots[2]?.find('.p-plans__active-badge').exists()).toBe(true);

    const cards = wrapper.findAllComponents(PlanCard);
    expect(cards[2]?.props('activePlan')).toBe(true);
    expect(cards[2]?.props('ctaLabel')).toBe('plano atual');
    expect(cards[2]?.props('disabled')).toBe(true);
    expect(cards[1]?.props('activePlan')).toBe(false);
    expect(cards[1]?.props('ctaLabel')).toBe('assinar');
  });

  it('redirects unauthenticated users to /entrar when clicking assinar', async () => {
    fetchMock.mockResolvedValueOnce(makeJsonResponse(SAMPLE_PLANS));

    const { wrapper, router } = await mountPlansPage();
    const cards = wrapper.findAllComponents(PlanCard);

    await cards[1]?.get('button.c-button').trigger('click');
    await flushPromises();

    expect(router.currentRoute.value.fullPath).toBe('/entrar');
    expect(wrapper.find('.p-plans__feedback').exists()).toBe(false);
  });

  it('subscribes authenticated user via POST /plans/:id/subscribe and updates active plan badge', async () => {
    useAuthSession().setSessionUser(makeUser(null));
    const updatedUser = makeUser(3, 'Vitalício');

    fetchMock
      .mockResolvedValueOnce(makeJsonResponse(SAMPLE_PLANS))
      .mockResolvedValueOnce(
        makeJsonResponse({
          id: 99,
          user_id: 10,
          plan_id: 3,
          plan_name: 'Vitalício',
          payment_value: 1997.99,
          created_at: '2026-01-01T00:00:00Z',
          expires_at: '2099-01-01T00:00:00Z',
        }),
      )
      .mockResolvedValueOnce(makeJsonResponse(updatedUser));

    const { wrapper, router } = await mountPlansPage();
    const cards = wrapper.findAllComponents(PlanCard);

    await cards[1]?.get('button.c-button').trigger('click');
    await flushPromises();

    expect(router.currentRoute.value.fullPath).toBe('/planos');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('http://localhost:3000/plans/3/subscribe');
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('POST');
    expect(fetchMock.mock.calls[2]?.[0]).toBe('http://localhost:3000/users/me');

    expect(cards[1]?.props('activePlan')).toBe(true);
    expect(cards[1]?.props('ctaLabel')).toBe('plano atual');
    expect(cards[1]?.props('disabled')).toBe(true);
    expect(wrapper.get('.p-plans__active-badge').text()).toBe('Plano atual');

    const banner = wrapper.get('.p-plans__feedback');
    expect(banner.attributes('role')).toBe('status');
    expect(banner.text()).toContain('Plano Vitalício ativado');
    expect(banner.text()).toContain('ada@example.com');
    expect(banner.text()).toContain('R$ 1.997,99');

    await banner.get('.p-plans__feedback-close').trigger('click');
    expect(wrapper.find('.p-plans__feedback').exists()).toBe(false);
  });

  it('shows error banner if plan subscription fails', async () => {
    useAuthSession().setSessionUser(makeUser(null));

    fetchMock
      .mockResolvedValueOnce(makeJsonResponse(SAMPLE_PLANS))
      .mockResolvedValueOnce(
        makeJsonResponse(
          { error: { code: 'BAD_REQUEST', message: 'Plano indisponível.' } },
          400,
        ),
      );

    const { wrapper } = await mountPlansPage();
    const cards = wrapper.findAllComponents(PlanCard);

    await cards[1]?.get('button.c-button').trigger('click');
    await flushPromises();

    const errorBanner = wrapper.get('.p-plans__feedback--error');
    expect(errorBanner.attributes('role')).toBe('alert');
    expect(errorBanner.text()).toContain('Plano indisponível.');
  });

  it('renders FAQ section and toggles FaqAccordionItem on click', async () => {
    fetchMock.mockResolvedValueOnce(makeJsonResponse(SAMPLE_PLANS));

    const { wrapper } = await mountPlansPage();

    const faqSection = wrapper.get('.p-plans__faq');
    expect(faqSection.get('.p-plans__faq-heading').text()).toBe('Perguntas Frequentes');

    const items = wrapper.findAllComponents(FaqAccordionItem);
    expect(items.length).toBeGreaterThanOrEqual(3);

    const firstItem = items[0];
    expect(firstItem).toBeDefined();
    if (!firstItem) {
      return;
    }

    const trigger = firstItem.get('button.c-faq-item__trigger');
    expect(trigger.attributes('aria-expanded')).toBe('false');

    await trigger.trigger('click');
    expect(firstItem.classes()).toContain('is-open');
    expect(trigger.attributes('aria-expanded')).toBe('true');

    await trigger.trigger('click');
    expect(firstItem.classes()).not.toContain('is-open');
    expect(trigger.attributes('aria-expanded')).toBe('false');
  });

  it('shows loading state then error banner and recovers on retry', async () => {
    let resolvePending: ((res: Response) => void) | undefined;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolvePending = resolve;
        }),
    );

    const router = createTestRouter();
    await router.push('/planos');
    await router.isReady();

    const wrapper = mount(PlansPage, {
      global: { plugins: [router] },
    });
    await flushPromises();

    expect(wrapper.find('.p-plans__state--loading').exists()).toBe(true);
    expect(wrapper.get('.p-plans__state--loading').text()).toContain('Carregando planos...');

    resolvePending?.(
      makeJsonResponse(
        {
          error: {
            code: 'INTERNAL_ERROR',
            message: 'Serviço temporariamente indisponível',
          },
        },
        500,
      ),
    );
    await flushPromises();

    const errorBox = wrapper.get('.p-plans__state--error');
    expect(errorBox.attributes('role')).toBe('alert');
    expect(errorBox.text()).toContain('Não foi possível carregar os planos.');
    expect(errorBox.text()).toContain('Serviço temporariamente indisponível');

    fetchMock.mockResolvedValueOnce(makeJsonResponse(SAMPLE_PLANS));
    await errorBox.get('button.p-plans__retry').trigger('click');
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(wrapper.find('.p-plans__state--error').exists()).toBe(false);
    expect(wrapper.findAllComponents(PlanCard)).toHaveLength(3);
  });
});
