import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import AdminShell from '@/components/molecules/AdminShell.vue';
import AppHeader from '@/components/molecules/AppHeader.vue';
import AvatarDropzone from '@/components/molecules/AvatarDropzone.vue';
import CourseSubTabs from '@/components/molecules/CourseSubTabs.vue';
import ProfileSideTabs from '@/components/molecules/ProfileSideTabs.vue';
import { useAuthSession } from '@/composables/api';
import { useAccountNavigation } from '@/composables/useAccountNavigation';
import ProfilePage from '@/pages/ProfilePage.vue';
import type { UserWithActivePlanDto } from '@/types/api';

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeUser(overrides: Partial<UserWithActivePlanDto> = {}): UserWithActivePlanDto {
  return {
    id: 1,
    email: 'user@example.com',
    username: 'linus',
    profile_picture: '/assets/linus.png',
    preferences: { theme: 'light' },
    role: 'student',
    active: true,
    created_at: '2026-01-01T00:00:00-03:00',
    updated_at: '2026-01-01T00:00:00-03:00',
    active_plan: {
      id: 10,
      user_id: 1,
      plan_id: 3,
      plan_name: 'Anual',
      payment_value: 29900,
      created_at: '2026-01-01T00:00:00-03:00',
      expires_at: '2027-01-01T00:00:00-03:00',
    },
    ...overrides,
  };
}

function requestPath(input: RequestInfo | URL): string {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  return new URL(raw).pathname;
}

function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', redirect: '/cursos' },
      { path: '/cursos', component: { template: '<div />' } },
      { path: '/planos', component: { template: '<div />' } },
      { path: '/entrar', component: { template: '<div />' } },
      { path: '/perfil/conta', component: ProfilePage, meta: { tab: 'account' } },
      { path: '/perfil/preferencias', component: ProfilePage, meta: { tab: 'preferences' } },
      { path: '/admin/planos', component: { template: '<div />' } },
      { path: '/admin/cursos', component: { template: '<div />' } },
      { path: '/admin/alunos', component: { template: '<div />' } },
    ],
  });
}

describe('useAccountNavigation', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    useAuthSession().clearSession();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    useAuthSession().clearSession();
  });

  function mountNavHarness(router: ReturnType<typeof createTestRouter>) {
    let navResult!: ReturnType<typeof useAccountNavigation>;
    const Harness = defineComponent({
      setup() {
        navResult = useAccountNavigation();
        return {};
      },
      template: '<div />',
    });

    const wrapper = mount(Harness, {
      global: { plugins: [router] },
    });

    return { wrapper, nav: navResult };
  }

  it('returns student tabs when user is not admin and admin tabs when user is admin', async () => {
    const router = createTestRouter();
    await router.push('/perfil/conta');
    await router.isReady();

    useAuthSession().setSessionUser(makeUser({ role: 'student' }));
    const { nav } = mountNavHarness(router);

    expect(nav.sidebarItems.value).toEqual([
      { id: 'account', label: 'conta', icon: 'account' },
      { id: 'preferences', label: 'preferencias', icon: 'preferences' },
      { id: 'logout', label: 'sair', icon: 'logout', intent: 'danger' },
    ]);

    useAuthSession().setSessionUser(makeUser({ role: 'admin' }));

    expect(nav.sidebarItems.value).toEqual([
      { id: 'account', label: 'conta', icon: 'account' },
      { id: 'preferences', label: 'preferencias', icon: 'preferences' },
      { id: 'plans', label: 'planos', icon: 'plans' },
      { id: 'courses', label: 'cursos', icon: 'courses' },
      { id: 'students', label: 'alunos', icon: 'students' },
      { id: 'logout', label: 'sair', icon: 'logout', intent: 'danger' },
    ]);
  });

  it('routes to account, preferences, and admin paths and handles logout', async () => {
    fetchMock.mockImplementation((input, init) => {
      if (requestPath(input) === '/auth/logout' && init?.method === 'POST') {
        return Promise.resolve(makeJsonResponse({ ok: true }, 200));
      }
      return Promise.resolve(makeJsonResponse({}, 404));
    });

    const router = createTestRouter();
    await router.push('/perfil/conta');
    await router.isReady();

    useAuthSession().setSessionUser(makeUser({ role: 'admin' }));
    const { nav } = mountNavHarness(router);

    await nav.navigateSidebarTab('preferences');
    expect(router.currentRoute.value.path).toBe('/perfil/preferencias');

    await nav.navigateSidebarTab('plans');
    expect(router.currentRoute.value.path).toBe('/admin/planos');

    await nav.navigateSidebarTab('courses');
    expect(router.currentRoute.value.path).toBe('/admin/cursos');

    await nav.navigateSidebarTab('students');
    expect(router.currentRoute.value.path).toBe('/admin/alunos');

    await nav.navigateSidebarTab('account');
    expect(router.currentRoute.value.path).toBe('/perfil/conta');

    await nav.navigateSidebarTab('logout');
    await flushPromises();

    const logoutCall = fetchMock.mock.calls.find(
      ([url, init]) => requestPath(url) === '/auth/logout' && init?.method === 'POST',
    );
    expect(logoutCall).toBeDefined();
    expect(useAuthSession().isAuthenticated.value).toBe(false);
    expect(router.currentRoute.value.path).toBe('/cursos');
  });

  it('captures logoutError when logout fails', async () => {
    fetchMock.mockResolvedValue(
      makeJsonResponse({ error: { code: 'SERVER_ERROR', message: 'Falha ao sair.' } }, 500),
    );

    const router = createTestRouter();
    await router.push('/admin/cursos');
    await router.isReady();

    useAuthSession().setSessionUser(makeUser({ role: 'admin' }));
    const { nav } = mountNavHarness(router);

    await nav.navigateSidebarTab('logout');
    await flushPromises();

    expect(nav.logoutError.value).toBe('Falha ao sair.');
    expect(router.currentRoute.value.path).toBe('/admin/cursos');
  });
});

describe('AdminShell', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    useAuthSession().clearSession();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    useAuthSession().clearSession();
  });

  it('renders AppHeader, ProfileSideTabs, and slot content and navigates on sidebar selection', async () => {
    useAuthSession().setSessionUser(
      makeUser({
        role: 'admin',
        username: 'grace',
        profile_picture: '/assets/grace.png',
      }),
    );

    const router = createTestRouter();
    await router.push('/admin/planos');
    await router.isReady();

    const wrapper = mount(AdminShell, {
      props: { activeTab: 'plans' },
      slots: { default: '<div class="test-admin-body">Conteudo admin</div>' },
      global: { plugins: [router] },
    });

    const header = wrapper.getComponent(AppHeader);
    expect(header.props('title')).toBe('grace');
    expect(header.props('subtitle')).toBe('Anual');
    expect(header.props('isAuthenticated')).toBe(true);
    expect(header.props('avatarSrc')).toBe('http://localhost:3000/assets/grace.png');

    const sideTabs = wrapper.getComponent(ProfileSideTabs);
    expect(sideTabs.props('activeId')).toBe('plans');
    expect(wrapper.get('.test-admin-body').text()).toBe('Conteudo admin');

    const buttons = sideTabs.findAll('button.c-profile-tabs__item');
    expect(buttons.map((button) => button.text())).toEqual([
      'conta',
      'preferencias',
      'planos',
      'cursos',
      'alunos',
      'sair',
    ]);

    await buttons[3]?.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/admin/cursos');

    await buttons[4]?.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/admin/alunos');
  });

  it('routes directly from ProfilePage admin sidebar tabs into admin pages', async () => {
    const adminUser = makeUser({ role: 'admin', username: 'ada_admin' });
    fetchMock.mockImplementation((input, init) => {
      if (requestPath(input) === '/users/me' && (init?.method ?? 'GET') === 'GET') {
        return Promise.resolve(makeJsonResponse(adminUser, 200));
      }
      return Promise.resolve(makeJsonResponse({}, 404));
    });

    const router = createTestRouter();
    await router.push('/perfil/conta');
    await router.isReady();

    const wrapper = mount(ProfilePage, {
      global: { plugins: [router] },
    });
    await flushPromises();

    const sideTabs = wrapper.getComponent(ProfileSideTabs);
    const buttons = sideTabs.findAll('button.c-profile-tabs__item');
    expect(buttons.map((button) => button.text())).toEqual([
      'conta',
      'preferencias',
      'planos',
      'cursos',
      'alunos',
      'sair',
    ]);

    await buttons[2]?.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/admin/planos');
  });
});

describe('CourseSubTabs', () => {
  it('renders Kubai line fill icons with triggers, active state, and emits update:modelValue', async () => {
    const wrapper = mount(CourseSubTabs, {
      props: { modelValue: 'general' },
    });

    const tabs = wrapper.findAll('button.c-course-sub-tabs__tab');
    expect(tabs).toHaveLength(3);
    expect(tabs.map((tab) => tab.text())).toEqual([
      'informacoes gerais',
      'categorias',
      'modulos',
    ]);

    for (const tab of tabs) {
      expect(tab.attributes('data-kubai-trigger')).toBeDefined();
    }

    expect(tabs[0]?.find('.kubai-icon-info').attributes('data-variant')).toBe('fill');
    expect(tabs[1]?.find('.kubai-icon-layers').attributes('data-variant')).toBe('fill');
    expect(tabs[2]?.find('.kubai-icon-book-open').attributes('data-variant')).toBe('fill');

    expect(tabs[0]?.classes()).toContain('is-active');
    expect(tabs[0]?.attributes('aria-selected')).toBe('true');
    expect(tabs[1]?.classes()).not.toContain('is-active');
    expect(tabs[1]?.attributes('aria-selected')).toBe('false');

    await tabs[1]?.trigger('click');
    expect(wrapper.emitted('update:modelValue')).toEqual([['categories']]);

    await tabs[2]?.trigger('click');
    expect(wrapper.emitted('update:modelValue')).toEqual([['categories'], ['modules']]);

    await wrapper.setProps({ modelValue: 'modules' });
    expect(tabs[0]?.classes()).not.toContain('is-active');
    expect(tabs[2]?.classes()).toContain('is-active');
    expect(tabs[2]?.attributes('aria-selected')).toBe('true');
  });
});

describe('AvatarDropzone custom props', () => {
  it('supports optional label and promptText props while preserving defaults', () => {
    const defaultWrapper = mount(AvatarDropzone);
    expect(defaultWrapper.find('.c-avatar-dropzone__label').exists()).toBe(false);
    expect(defaultWrapper.get('.c-avatar-dropzone').attributes('aria-label')).toBe(
      'Selecionar foto de perfil',
    );
    expect(defaultWrapper.get('.c-avatar-dropzone__caption').text()).toBe(
      'Arraste ou selecione sua foto de perfil',
    );

    const customWrapper = mount(AvatarDropzone, {
      props: {
        label: 'Capa do curso',
        promptText: 'Arraste ou selecione a capa do curso',
      },
    });
    expect(customWrapper.get('.c-avatar-dropzone__label').text()).toBe('Capa do curso');
    expect(customWrapper.get('.c-avatar-dropzone').attributes('aria-label')).toBe('Capa do curso');
    expect(customWrapper.get('.c-avatar-dropzone__caption').text()).toBe(
      'Arraste ou selecione a capa do curso',
    );
  });
});
