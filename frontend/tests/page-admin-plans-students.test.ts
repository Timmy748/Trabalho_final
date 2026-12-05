import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import BaseButton from '@/components/atoms/BaseButton.vue';
import TagChip from '@/components/atoms/TagChip.vue';
import UserAvatar from '@/components/atoms/UserAvatar.vue';
import AdminShell from '@/components/molecules/AdminShell.vue';
import { useAuthSession } from '@/composables/api';
import AdminPlansPage from '@/pages/AdminPlansPage.vue';
import AdminStudentsPage from '@/pages/AdminStudentsPage.vue';
import type {
  CourseDto,
  CoursesListDto,
  PaginatedUsersDto,
  PlanDetailsDto,
  PlanDto,
  PublicUserDto,
  UserPlanDto,
  UserWithActivePlanDto,
} from '@/types/api';

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeAdminSessionUser(): UserWithActivePlanDto {
  return {
    id: 1,
    email: 'admin@example.com',
    username: 'Admin Root',
    profile_picture: null,
    preferences: { theme: 'light' },
    role: 'admin',
    active: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    active_plan: null,
  };
}

function makePlan(overrides: Partial<PlanDto> = {}): PlanDto {
  return {
    id: 1,
    name: 'Basico',
    value: 497.99,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeCourse(overrides: Partial<CourseDto> = {}): CourseDto {
  return {
    id: 10,
    name: 'Vue 3 Completo',
    slug: 'vue-3-completo',
    description: 'Curso completo de Vue 3',
    thumbnailUrl: null,
    categoryIds: [1],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makePublicUser(overrides: Partial<PublicUserDto> = {}): PublicUserDto {
  return {
    id: 20,
    email: 'ada@example.com',
    username: 'Ada Lovelace',
    profile_picture: '/assets/ada.png',
    preferences: {},
    role: 'student',
    active: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeUserDetail(overrides: Partial<UserWithActivePlanDto> = {}): UserWithActivePlanDto {
  return {
    ...makePublicUser(),
    active_plan: {
      id: 77,
      user_id: 20,
      plan_id: 1,
      plan_name: 'Basico',
      payment_value: 497.99,
      created_at: '2026-01-01T00:00:00Z',
      expires_at: '2026-12-31T23:59:59Z',
    },
    ...overrides,
  };
}

function requestUrl(input: RequestInfo | URL): URL {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  return new URL(raw);
}

function requestMethod(init?: RequestInit): string {
  return (init?.method ?? 'GET').toUpperCase();
}

function parseBody(init?: RequestInit): unknown {
  if (typeof init?.body !== 'string') {
    throw new Error('Expected JSON string request body');
  }
  return JSON.parse(init.body) as unknown;
}

function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', redirect: '/admin/planos' },
      { path: '/cursos', component: { template: '<div />' } },
      { path: '/planos', component: { template: '<div />' } },
      { path: '/entrar', component: { template: '<div />' } },
      { path: '/perfil/conta', component: { template: '<div />' } },
      { path: '/perfil/preferencias', component: { template: '<div />' } },
      { path: '/admin/planos', component: AdminPlansPage },
      { path: '/admin/cursos', component: { template: '<div />' } },
      { path: '/admin/alunos', component: AdminStudentsPage },
    ],
  });
}

describe('AdminPlansPage', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    useAuthSession().clearSession();
    useAuthSession().setSessionUser(makeAdminSessionUser());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    useAuthSession().clearSession();
  });

  async function mountPlansPage() {
    const router = createTestRouter();
    await router.push('/admin/planos');
    await router.isReady();
    const wrapper = mount(AdminPlansPage, {
      global: { plugins: [router] },
    });
    await flushPromises();
    return { wrapper, router };
  }

  it('loads and renders existing plans with formatted prices and kubai fill icons', async () => {
    const plans: readonly PlanDto[] = [
      makePlan({ id: 1, name: 'Basico', value: 497.99 }),
      makePlan({ id: 2, name: 'Vitalício', value: 1997.99 }),
    ];
    const coursesPayload: CoursesListDto = {
      courses: [makeCourse({ id: 10, name: 'Vue 3 Completo' })],
    };

    fetchMock.mockImplementation((input) => {
      const url = requestUrl(input);
      if (url.pathname === '/plans') {
        return Promise.resolve(makeJsonResponse(plans));
      }
      if (url.pathname === '/courses') {
        return Promise.resolve(makeJsonResponse(coursesPayload));
      }
      return Promise.resolve(makeJsonResponse({}, 404));
    });

    const { wrapper } = await mountPlansPage();

    const shell = wrapper.getComponent(AdminShell);
    expect(shell.props('activeTab')).toBe('plans');
    expect(wrapper.find('h1').text()).toBe('Planos');
    expect(wrapper.text()).toContain('Criar plano');
    expect(wrapper.text()).toContain('Planos Existentes');
    expect(wrapper.text()).toContain('Basico');
    expect(wrapper.text()).toContain('Vitalício');
    expect(wrapper.text()).toContain('R$ 497,99');
    expect(wrapper.text()).toContain('R$ 1.997,99');

    const pencilIcons = wrapper.findAll('.kubai-icon-pencil');
    const trashIcons = wrapper.findAll('.kubai-icon-trash');
    expect(pencilIcons).toHaveLength(2);
    expect(trashIcons).toHaveLength(2);
    expect(pencilIcons[0]?.attributes('data-variant')).toBe('fill');
    expect(trashIcons[0]?.attributes('data-variant')).toBe('fill');

    const dangerButtons = wrapper.findAll('button.p-admin-plans__danger-button');
    expect(dangerButtons).toHaveLength(2);
    expect(dangerButtons[0]?.attributes('data-kubai-trigger')).toBeDefined();
  });

  it('validates empty fields and creates a new plan via POST /plans', async () => {
    let currentPlans: PlanDto[] = [makePlan({ id: 1, name: 'Basico', value: 497.99 })];

    fetchMock.mockImplementation((input, init) => {
      const url = requestUrl(input);
      const method = requestMethod(init);
      if (url.pathname === '/plans' && method === 'GET') {
        return Promise.resolve(makeJsonResponse(currentPlans));
      }
      if (url.pathname === '/courses' && method === 'GET') {
        return Promise.resolve(makeJsonResponse({ courses: [] }));
      }
      if (url.pathname === '/plans' && method === 'POST') {
        const body = parseBody(init) as { name: string; value: number };
        const created = makePlan({ id: 2, name: body.name, value: body.value });
        currentPlans = [...currentPlans, created];
        return Promise.resolve(makeJsonResponse(created, 201));
      }
      return Promise.resolve(makeJsonResponse({}, 404));
    });

    const { wrapper } = await mountPlansPage();

    await wrapper.get('form.p-admin-plans__form').trigger('submit');
    await flushPromises();

    expect(wrapper.text()).toContain('Informe o nome do plano.');
    expect(wrapper.text()).toContain('Informe um valor válido.');
    expect(fetchMock.mock.calls.filter((call) => requestMethod(call[1]) === 'POST')).toHaveLength(0);

    await wrapper.get('#admin-plan-name').setValue('Intermediario');
    await wrapper.get('#admin-plan-value').setValue('997,50');
    await wrapper.get('form.p-admin-plans__form').trigger('submit');
    await flushPromises();

    const postCall = fetchMock.mock.calls.find(
      (call) => requestUrl(call[0]).pathname === '/plans' && requestMethod(call[1]) === 'POST',
    );
    expect(postCall).toBeDefined();
    expect(parseBody(postCall?.[1])).toEqual({
      name: 'Intermediario',
      value: 997.5,
    });
    expect(wrapper.text()).toContain('Plano criado com sucesso.');
    expect(wrapper.text()).toContain('Intermediario');
    expect(wrapper.text()).toContain('R$ 997,50');
  });

  it('edits a plan, syncs linked courses, and supports cancelar edit with voltar tertiary button', async () => {
    const initialPlan = makePlan({ id: 3, name: 'Pro', value: 1200 });
    let planDetails: PlanDetailsDto = {
      ...initialPlan,
      courses: [makeCourse({ id: 10, name: 'Vue 3 Completo' })],
    };
    const allCourses: readonly CourseDto[] = [
      makeCourse({ id: 10, name: 'Vue 3 Completo' }),
      makeCourse({ id: 11, name: 'TypeScript Avançado', slug: 'ts-avancado' }),
    ];

    fetchMock.mockImplementation((input, init) => {
      const url = requestUrl(input);
      const method = requestMethod(init);
      if (url.pathname === '/plans' && method === 'GET') {
        return Promise.resolve(makeJsonResponse([planDetails]));
      }
      if (url.pathname === '/courses' && method === 'GET') {
        return Promise.resolve(makeJsonResponse({ courses: allCourses }));
      }
      if (url.pathname === '/plans/3' && method === 'GET') {
        return Promise.resolve(makeJsonResponse(planDetails));
      }
      if (url.pathname === '/plans/3' && method === 'PATCH') {
        const body = parseBody(init) as { name: string; value: number };
        planDetails = { ...planDetails, name: body.name, value: body.value };
        return Promise.resolve(makeJsonResponse(planDetails));
      }
      if (url.pathname === '/plans/3/courses' && method === 'POST') {
        return Promise.resolve(makeJsonResponse(planDetails));
      }
      if (url.pathname === '/plans/3/courses/10' && method === 'DELETE') {
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return Promise.resolve(makeJsonResponse({}, 404));
    });

    const { wrapper } = await mountPlansPage();

    const editButton = wrapper
      .findAllComponents(BaseButton)
      .find((btn) => btn.props('label') === 'editar');
    expect(editButton?.props('variant')).toBe('tertiary');
    await editButton?.trigger('click');
    await flushPromises();

    expect(wrapper.text()).toContain('Editar plano');
    expect((wrapper.get('#admin-plan-name').element as HTMLInputElement).value).toBe('Pro');
    expect((wrapper.get('#admin-plan-value').element as HTMLInputElement).value).toBe('1.200,00');

    const voltarBtn = wrapper
      .findAllComponents(BaseButton)
      .find((btn) => btn.props('label') === 'voltar');
    expect(voltarBtn?.props('variant')).toBe('tertiary');
    await voltarBtn?.trigger('click');
    await flushPromises();

    expect(wrapper.text()).toContain('Criar plano');
    expect(
      fetchMock.mock.calls.filter((call) => requestMethod(call[1]) === 'PATCH'),
    ).toHaveLength(0);

    await wrapper
      .findAllComponents(BaseButton)
      .find((btn) => btn.props('label') === 'editar')
      ?.trigger('click');
    await flushPromises();

    await wrapper.get('#admin-plan-name').setValue('Pro Plus');
    await wrapper.get('#admin-plan-value').setValue('1499.90');

    const checkboxes = wrapper.findAll('input.p-admin-plans__course-checkbox');
    expect(checkboxes).toHaveLength(2);
    expect((checkboxes[0]?.element as HTMLInputElement).checked).toBe(true);
    expect((checkboxes[1]?.element as HTMLInputElement).checked).toBe(false);

    await checkboxes[0]?.setValue(false);
    await checkboxes[1]?.setValue(true);

    await wrapper.get('form.p-admin-plans__form').trigger('submit');
    await flushPromises();

    const patchCall = fetchMock.mock.calls.find(
      (call) => requestUrl(call[0]).pathname === '/plans/3' && requestMethod(call[1]) === 'PATCH',
    );
    expect(patchCall).toBeDefined();
    expect(parseBody(patchCall?.[1])).toEqual({ name: 'Pro Plus', value: 1499.9 });

    const linkCall = fetchMock.mock.calls.find(
      (call) =>
        requestUrl(call[0]).pathname === '/plans/3/courses' && requestMethod(call[1]) === 'POST',
    );
    expect(linkCall).toBeDefined();
    expect(parseBody(linkCall?.[1])).toEqual({ course_ids: [11] });

    const unlinkCall = fetchMock.mock.calls.find(
      (call) =>
        requestUrl(call[0]).pathname === '/plans/3/courses/10' &&
        requestMethod(call[1]) === 'DELETE',
    );
    expect(unlinkCall).toBeDefined();
    expect(wrapper.text()).toContain('Plano atualizado com sucesso.');
    expect(wrapper.text()).toContain('Criar plano');
  });

  it('confirms and deletes a plan and surfaces API errors when deletion fails', async () => {
    let currentPlans: PlanDto[] = [
      makePlan({ id: 1, name: 'Basico', value: 497.99 }),
      makePlan({ id: 2, name: 'Vitalício', value: 1997.99 }),
    ];

    fetchMock.mockImplementation((input, init) => {
      const url = requestUrl(input);
      const method = requestMethod(init);
      if (url.pathname === '/plans' && method === 'GET') {
        return Promise.resolve(makeJsonResponse(currentPlans));
      }
      if (url.pathname === '/courses' && method === 'GET') {
        return Promise.resolve(makeJsonResponse({ courses: [] }));
      }
      if (url.pathname === '/plans/1' && method === 'DELETE') {
        currentPlans = currentPlans.filter((plan) => plan.id !== 1);
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (url.pathname === '/plans/2' && method === 'DELETE') {
        return Promise.resolve(
          makeJsonResponse(
            {
              error: {
                code: 'plan_in_use',
                message: 'Plano em uso por alunos ativos.',
              },
            },
            409,
          ),
        );
      }
      return Promise.resolve(makeJsonResponse({}, 404));
    });

    const { wrapper } = await mountPlansPage();

    const firstDeleteBtn = wrapper.findAll('button.p-admin-plans__danger-button')[0];
    await firstDeleteBtn?.trigger('click');
    await flushPromises();

    expect(wrapper.text()).toContain('confirmar exclusão?');
    const cancelBtn = wrapper
      .findAllComponents(BaseButton)
      .find((btn) => btn.props('label') === 'cancelar');
    expect(cancelBtn?.props('variant')).toBe('tertiary');
    await cancelBtn?.trigger('click');
    await flushPromises();

    expect(wrapper.text()).not.toContain('confirmar exclusão?');
    expect(
      fetchMock.mock.calls.filter((call) => requestMethod(call[1]) === 'DELETE'),
    ).toHaveLength(0);

    await wrapper.findAll('button.p-admin-plans__danger-button')[0]?.trigger('click');
    await flushPromises();
    await wrapper.get('.p-admin-plans__confirm-delete button.p-admin-plans__danger-button').trigger('click');
    await flushPromises();

    expect(
      fetchMock.mock.calls.some(
        (call) => requestUrl(call[0]).pathname === '/plans/1' && requestMethod(call[1]) === 'DELETE',
      ),
    ).toBe(true);
    expect(wrapper.text()).toContain('Plano excluído com sucesso.');

    await wrapper.findAll('button.p-admin-plans__danger-button')[0]?.trigger('click');
    await flushPromises();
    await wrapper.get('.p-admin-plans__confirm-delete button.p-admin-plans__danger-button').trigger('click');
    await flushPromises();

    expect(wrapper.text()).toContain('Plano em uso por alunos ativos.');
  });
});

describe('AdminStudentsPage', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    useAuthSession().clearSession();
    useAuthSession().setSessionUser(makeAdminSessionUser());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    useAuthSession().clearSession();
  });

  async function mountStudentsPage() {
    const router = createTestRouter();
    await router.push('/admin/alunos');
    await router.isReady();
    const wrapper = mount(AdminStudentsPage, {
      global: { plugins: [router] },
    });
    await flushPromises();
    return { wrapper, router };
  }

  it('loads users grid, filters by role/active/search, and paginates', async () => {
    const page1Users: PaginatedUsersDto = {
      items: [
        makePublicUser({ id: 20, username: 'Ada Lovelace', email: 'ada@example.com', active: true, role: 'student' }),
        makePublicUser({ id: 21, username: 'Grace Hopper', email: 'grace@example.com', active: false, role: 'admin' }),
      ],
      total: 11,
      page: 1,
      limit: 9,
      total_pages: 2,
    };
    const page2Users: PaginatedUsersDto = {
      items: [
        makePublicUser({ id: 22, username: 'Alan Turing', email: 'alan@example.com', active: true, role: 'student' }),
      ],
      total: 11,
      page: 2,
      limit: 9,
      total_pages: 2,
    };

    fetchMock.mockImplementation((input) => {
      const url = requestUrl(input);
      if (url.pathname === '/plans') {
        return Promise.resolve(makeJsonResponse([makePlan()]));
      }
      if (url.pathname === '/users') {
        const page = url.searchParams.get('page');
        if (page === '2') {
          return Promise.resolve(makeJsonResponse(page2Users));
        }
        return Promise.resolve(makeJsonResponse(page1Users));
      }
      return Promise.resolve(makeJsonResponse({}, 404));
    });

    const { wrapper } = await mountStudentsPage();

    const shell = wrapper.getComponent(AdminShell);
    expect(shell.props('activeTab')).toBe('students');
    expect(wrapper.find('h1').text()).toBe('Alunos');
    expect(wrapper.findAllComponents(UserAvatar).length).toBeGreaterThanOrEqual(2);
    const cardTagLabels = wrapper
      .findAllComponents(TagChip)
      .filter((chip) => !chip.props('interactive'))
      .map((chip) => chip.props('label'));
    expect(cardTagLabels).toEqual(['ativo', 'aluno', 'inativo', 'admin']);
    expect(wrapper.text()).toContain('Ada Lovelace');
    expect(wrapper.text()).toContain('Grace Hopper');
    expect(wrapper.text()).toContain('ativo');
    expect(wrapper.text()).toContain('inativo');
    expect(wrapper.text()).toContain('Página 1 de 2');

    const roleGroup = wrapper.get('[aria-label="Filtrar por papel"]');
    const adminChip = roleGroup
      .findAll('button')
      .find((chip) => chip.text().trim() === 'admin');
    await adminChip?.trigger('click');
    await flushPromises();

    const lastRoleUrl = requestUrl(fetchMock.mock.calls.at(-1)?.[0] ?? '');
    expect(lastRoleUrl.pathname).toBe('/users');
    expect(lastRoleUrl.searchParams.get('role')).toBe('admin');

    const statusGroup = wrapper.get('[aria-label="Filtrar por status"]');
    const inactiveChip = statusGroup
      .findAll('button')
      .find((chip) => chip.text().trim() === 'inativos');
    await inactiveChip?.trigger('click');
    await flushPromises();

    const lastActiveUrl = requestUrl(fetchMock.mock.calls.at(-1)?.[0] ?? '');
    expect(lastActiveUrl.searchParams.get('active')).toBe('false');

    await wrapper.get('#admin-students-search').setValue('alan');
    await wrapper.get('form.p-admin-students__search-form').trigger('submit');
    await flushPromises();

    const searchUrl = requestUrl(fetchMock.mock.calls.at(-1)?.[0] ?? '');
    expect(searchUrl.searchParams.get('search')).toBe('alan');

    const nextPageBtn = wrapper
      .findAllComponents(BaseButton)
      .find((btn) => btn.props('label') === 'próximo');
    await nextPageBtn?.trigger('click');
    await flushPromises();

    const page2Url = requestUrl(fetchMock.mock.calls.at(-1)?.[0] ?? '');
    expect(page2Url.searchParams.get('page')).toBe('2');
    expect(wrapper.text()).toContain('Alan Turing');
    expect(wrapper.text()).toContain('Página 2 de 2');
  });

  it('opens student detail, updates role/active, assigns plan, and returns via voltar', async () => {
    const initialDetail = makeUserDetail({
      id: 20,
      username: 'Ada Lovelace',
      email: 'ada@example.com',
      role: 'student',
      active: true,
    });
    const plans: readonly PlanDto[] = [
      makePlan({ id: 1, name: 'Basico', value: 497.99 }),
      makePlan({ id: 2, name: 'Vitalício', value: 1997.99 }),
    ];

    fetchMock.mockImplementation((input, init) => {
      const url = requestUrl(input);
      const method = requestMethod(init);
      if (url.pathname === '/plans' && method === 'GET') {
        return Promise.resolve(makeJsonResponse(plans));
      }
      if (url.pathname === '/users' && method === 'GET') {
        return Promise.resolve(
          makeJsonResponse({
            items: [initialDetail],
            total: 1,
            page: 1,
            limit: 9,
            total_pages: 1,
          }),
        );
      }
      if (url.pathname === '/users/20' && method === 'GET') {
        return Promise.resolve(makeJsonResponse(initialDetail));
      }
      if (url.pathname === '/users/20' && method === 'PATCH') {
        const body = parseBody(init) as { role: 'student' | 'admin'; active: boolean };
        return Promise.resolve(
          makeJsonResponse({
            ...initialDetail,
            role: body.role,
            active: body.active,
          }),
        );
      }
      if (url.pathname === '/users/20/plan' && method === 'POST') {
        const body = parseBody(init) as {
          plan_id: number;
          payment_value: number;
          duration_days?: number;
        };
        const assigned: UserPlanDto = {
          id: 99,
          user_id: 20,
          plan_id: body.plan_id,
          plan_name: 'Vitalício',
          payment_value: body.payment_value,
          created_at: '2026-06-01T00:00:00Z',
          expires_at: '2027-06-01T00:00:00Z',
        };
        return Promise.resolve(makeJsonResponse(assigned, 201));
      }
      return Promise.resolve(makeJsonResponse({}, 404));
    });

    const { wrapper } = await mountStudentsPage();

    const editBtn = wrapper
      .findAllComponents(BaseButton)
      .find((btn) => btn.props('label') === 'editar');
    expect(editBtn?.props('variant')).toBe('tertiary');
    await editBtn?.trigger('click');
    await flushPromises();

    expect(wrapper.text()).toContain('Permissões e Status');
    expect(wrapper.text()).toContain('Atribuir / Renovar Plano');
    expect(wrapper.text()).toContain('Basico');
    expect((wrapper.get('#admin-student-payment-value').element as HTMLInputElement).value).toBe(
      '497,99',
    );

    await wrapper.get('#admin-student-role').setValue('admin');
    await wrapper.get('input.p-admin-students-detail__checkbox').setValue(false);
    await wrapper.get('form.p-admin-students-detail__form').trigger('submit');
    await flushPromises();

    const patchCall = fetchMock.mock.calls.find(
      (call) => requestUrl(call[0]).pathname === '/users/20' && requestMethod(call[1]) === 'PATCH',
    );
    expect(patchCall).toBeDefined();
    expect(parseBody(patchCall?.[1])).toEqual({ role: 'admin', active: false });
    expect(wrapper.text()).toContain('Permissões e status atualizados com sucesso.');

    await wrapper.get('#admin-student-plan').setValue('2');
    expect((wrapper.get('#admin-student-payment-value').element as HTMLInputElement).value).toBe(
      '1.997,99',
    );
    await wrapper.get('#admin-student-duration-days').setValue('365');

    const assignBtn = wrapper
      .findAllComponents(BaseButton)
      .find((btn) => btn.props('label') === 'atribuir plano');
    await assignBtn?.trigger('click');
    await flushPromises();

    const assignCall = fetchMock.mock.calls.find(
      (call) =>
        requestUrl(call[0]).pathname === '/users/20/plan' && requestMethod(call[1]) === 'POST',
    );
    expect(assignCall).toBeDefined();
    expect(parseBody(assignCall?.[1])).toEqual({
      plan_id: 2,
      payment_value: 1997.99,
      duration_days: 365,
    });
    expect(wrapper.text()).toContain('Plano atribuído com sucesso.');
    expect(wrapper.text()).toContain('Vitalício');

    const voltarBtn = wrapper
      .findAllComponents(BaseButton)
      .find((btn) => btn.props('label') === 'voltar');
    expect(voltarBtn?.props('variant')).toBe('tertiary');
    await voltarBtn?.trigger('click');
    await flushPromises();

    expect(wrapper.find('h1').text()).toBe('Alunos');
    expect(wrapper.text()).toContain('Ada Lovelace');
  });
});
