import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import BaseButton from '@/components/atoms/BaseButton.vue';
import BaseInput from '@/components/atoms/BaseInput.vue';
import ThemeOptionPill from '@/components/atoms/ThemeOptionPill.vue';
import AppHeader from '@/components/molecules/AppHeader.vue';
import AvatarDropzone from '@/components/molecules/AvatarDropzone.vue';
import ProfileSideTabs from '@/components/molecules/ProfileSideTabs.vue';
import { useAuthSession } from '@/composables/api';
import {
  THEME_STORAGE_KEY,
  useThemePreference,
} from '@/composables/theme/useThemePreference';
import ProfilePage from '@/pages/ProfilePage.vue';
import type { PublicUserDto, UserWithActivePlanDto } from '@/types/api';

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makePublicUser(overrides: Partial<PublicUserDto> = {}): PublicUserDto {
  return {
    id: 7,
    email: 'ada@example.com',
    username: 'ada',
    profile_picture: 'https://example.com/ada.png',
    preferences: { theme: 'light', notifications: true },
    role: 'student',
    active: true,
    created_at: '2026-01-01T00:00:00-03:00',
    updated_at: '2026-01-01T00:00:00-03:00',
    ...overrides,
  };
}

function makeUserWithPlan(
  overrides: Partial<UserWithActivePlanDto> = {},
): UserWithActivePlanDto {
  return {
    ...makePublicUser(),
    active_plan: {
      id: 12,
      user_id: 7,
      plan_id: 2,
      plan_name: 'Pro',
      payment_value: 9900,
      created_at: '2026-01-01T00:00:00-03:00',
      expires_at: '2026-12-31T23:59:59-03:00',
    },
    ...overrides,
  };
}

function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', redirect: '/perfil/conta' },
      { path: '/cursos', component: { template: '<div />' } },
      { path: '/planos', component: { template: '<div />' } },
      { path: '/entrar', component: { template: '<div />' } },
      {
        path: '/perfil/conta',
        component: ProfilePage,
        meta: { tab: 'account' },
      },
      {
        path: '/perfil/preferencias',
        component: ProfilePage,
        meta: { tab: 'preferences' },
      },
    ],
  });
}

function requestPath(input: RequestInfo | URL): string {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  return new URL(raw).pathname;
}

function parseRequestBody(body: BodyInit | null | undefined): unknown {
  if (typeof body !== 'string') {
    throw new Error('Expected stringified JSON request body');
  }
  return JSON.parse(body) as unknown;
}

describe('ProfilePage', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: false,
        media: '(prefers-color-scheme: dark)',
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(() => true),
      })),
    );
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
    useAuthSession().clearSession();
    useThemePreference().setThemePreference('system');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    useAuthSession().clearSession();
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  it('hydrates account data, uploads avatar file to /uploads/image, and saves /assets URL via PATCH /users/me', async () => {
    const hydratedUser = makeUserWithPlan();
    const updatedUser = makePublicUser({
      username: 'ada_lovelace',
      profile_picture: '/assets/uploaded-avatar.png',
    });

    fetchMock.mockImplementation((input, init) => {
      const path = requestPath(input);
      const method = init?.method ?? 'GET';
      if (path === '/users/me' && method === 'GET') {
        return Promise.resolve(makeJsonResponse(hydratedUser, 200));
      }
      if (path === '/uploads/image' && method === 'POST') {
        return Promise.resolve(
          makeJsonResponse(
            { url: '/assets/uploaded-avatar.png', fileName: 'uploaded-avatar.png' },
            201,
          ),
        );
      }
      if (path === '/users/me' && method === 'PATCH') {
        return Promise.resolve(makeJsonResponse(updatedUser, 200));
      }
      return Promise.resolve(makeJsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404));
    });

    const router = createTestRouter();
    await router.push('/perfil/conta');
    await router.isReady();

    const wrapper = mount(ProfilePage, {
      global: { plugins: [router] },
    });
    await flushPromises();

    expect(wrapper.classes()).toContain('p-profile');
    expect(wrapper.find('.p-profile__layout').exists()).toBe(true);
    expect(wrapper.find('.p-profile__content').exists()).toBe(true);

    const header = wrapper.getComponent(AppHeader);
    expect(header.props('activeRoute')).toBe('profile');
    expect(header.props('title')).toBe('ada');
    expect(header.props('subtitle')).toBe('Pro');
    expect(header.props('isAuthenticated')).toBe(true);

    const dropzone = wrapper.getComponent(AvatarDropzone);
    expect(dropzone.props('previewUrl')).toBe('https://example.com/ada.png');

    const inputs = wrapper.findAllComponents(BaseInput);
    expect(inputs).toHaveLength(2);
    expect(inputs[0]?.props('modelValue')).toBe('ada');
    expect(inputs[0]?.props('disabled')).toBe(false);
    expect(inputs[1]?.props('modelValue')).toBe('ada@example.com');
    expect(inputs[1]?.props('disabled')).toBe(true);

    const avatarFile = new File([new Uint8Array([1, 2, 3])], 'avatar.png', { type: 'image/png' });
    dropzone.vm.$emit('fileSelected', avatarFile);
    dropzone.vm.$emit('dataUrlReady', 'data:image/png;base64,abc123');
    await nextTick();
    expect(dropzone.props('previewUrl')).toBe('data:image/png;base64,abc123');
    await flushPromises();

    const uploadCall = fetchMock.mock.calls.find(
      ([url, init]) => requestPath(url) === '/uploads/image' && init?.method === 'POST',
    );
    expect(uploadCall).toBeDefined();
    expect(uploadCall?.[1]?.body).toBeInstanceOf(FormData);

    await inputs[0]?.get('input.c-input__control').setValue('ada_lovelace');
    await wrapper.get('form.p-profile__account-form').trigger('submit.prevent');
    await flushPromises();

    const patchCall = fetchMock.mock.calls.find(
      ([url, init]) => requestPath(url) === '/users/me' && init?.method === 'PATCH',
    );
    expect(patchCall).toBeDefined();
    expect(parseRequestBody(patchCall?.[1]?.body)).toEqual({
      username: 'ada_lovelace',
      profile_picture: '/assets/uploaded-avatar.png',
    });

    expect(header.props('avatarSrc')).toBe('http://localhost:3000/assets/uploaded-avatar.png');

    const feedback = wrapper.get('.p-profile__feedback--success');
    expect(feedback.attributes('role')).toBe('status');
    expect(feedback.text()).toContain('atualizados com sucesso');
  });

  it('renders error feedback when PATCH /users/me fails during account update', async () => {
    const hydratedUser = makeUserWithPlan();

    fetchMock.mockImplementation((input, init) => {
      const path = requestPath(input);
      const method = init?.method ?? 'GET';
      if (path === '/users/me' && method === 'GET') {
        return Promise.resolve(makeJsonResponse(hydratedUser, 200));
      }
      if (path === '/users/me' && method === 'PATCH') {
        return Promise.resolve(
          makeJsonResponse(
            { error: { code: 'VALIDATION_ERROR', message: 'Nome de usuário já em uso.' } },
            409,
          ),
        );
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

    await wrapper.get('form.p-profile__account-form').trigger('submit.prevent');
    await flushPromises();

    const feedback = wrapper.get('.p-profile__feedback--error');
    expect(feedback.attributes('role')).toBe('alert');
    expect(feedback.text()).toBe('Nome de usuário já em uso.');
  });

  it('switches between conta and preferencias tabs via ProfileSideTabs and syncs route', async () => {
    fetchMock.mockResolvedValue(makeJsonResponse(makeUserWithPlan(), 200));

    const router = createTestRouter();
    await router.push('/perfil/conta');
    await router.isReady();

    const wrapper = mount(ProfilePage, {
      global: { plugins: [router] },
    });
    await flushPromises();

    const sideTabs = wrapper.getComponent(ProfileSideTabs);
    expect(sideTabs.props('activeId')).toBe('account');
    expect(wrapper.find('form.p-profile__account-form').exists()).toBe(true);

    const buttons = sideTabs.findAll('button.c-profile-tabs__item');
    expect(buttons).toHaveLength(3);
    expect(buttons[0]?.text()).toBe('conta');
    expect(buttons[1]?.text()).toBe('preferencias');
    expect(buttons[2]?.text()).toBe('sair');

    await buttons[1]?.trigger('click');
    await flushPromises();

    expect(sideTabs.props('activeId')).toBe('preferences');
    expect(router.currentRoute.value.path).toBe('/perfil/preferencias');
    expect(wrapper.find('.p-profile__preferences').exists()).toBe(true);
    expect(wrapper.get('.p-profile__title').text()).toBe('Preferencias');
    expect(wrapper.get('.p-profile__subtitle').text()).toBe('tema');

    await buttons[0]?.trigger('click');
    await flushPromises();

    expect(sideTabs.props('activeId')).toBe('account');
    expect(router.currentRoute.value.path).toBe('/perfil/conta');
    expect(wrapper.find('form.p-profile__account-form').exists()).toBe(true);
  });

  it('updates useThemePreference immediately and persists theme via PATCH /users/me when authenticated', async () => {
    const hydratedUser = makeUserWithPlan({
      preferences: { theme: 'light', notifications: true },
    });

    fetchMock.mockImplementation((input, init) => {
      const path = requestPath(input);
      const method = init?.method ?? 'GET';
      if (path === '/users/me' && method === 'GET') {
        return Promise.resolve(makeJsonResponse(hydratedUser, 200));
      }
      if (path === '/users/me' && method === 'PATCH') {
        const body = parseRequestBody(init?.body) as { preferences: Record<string, unknown> };
        return Promise.resolve(
          makeJsonResponse(
            makePublicUser({
              preferences: body.preferences as PublicUserDto['preferences'],
            }),
            200,
          ),
        );
      }
      return Promise.resolve(makeJsonResponse({}, 404));
    });

    const router = createTestRouter();
    await router.push('/perfil/preferencias');
    await router.isReady();

    const wrapper = mount(ProfilePage, {
      global: { plugins: [router] },
    });
    await flushPromises();

    const pills = wrapper.findAllComponents(ThemeOptionPill);
    expect(pills).toHaveLength(3);
    expect(pills[0]?.props('label')).toBe('claro');
    expect(pills[0]?.props('active')).toBe(true);
    expect(pills[1]?.props('label')).toBe('escuro');
    expect(pills[2]?.props('label')).toBe('sistema');

    await pills[1]?.trigger('click');
    expect(useThemePreference().preference.value).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');

    await flushPromises();

    let patchCalls = fetchMock.mock.calls.filter(
      ([url, init]) => requestPath(url) === '/users/me' && init?.method === 'PATCH',
    );
    expect(patchCalls).toHaveLength(1);
    expect(parseRequestBody(patchCalls[0]?.[1]?.body)).toEqual({
      preferences: {
        notifications: true,
        theme: 'dark',
      },
    });

    await pills[2]?.trigger('click');
    expect(useThemePreference().preference.value).toBe('system');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);

    await flushPromises();

    patchCalls = fetchMock.mock.calls.filter(
      ([url, init]) => requestPath(url) === '/users/me' && init?.method === 'PATCH',
    );
    expect(patchCalls).toHaveLength(2);
    expect(parseRequestBody(patchCalls[1]?.[1]?.body)).toEqual({
      preferences: {
        notifications: true,
        theme: 'system',
      },
    });
  });

  it('invokes POST /auth/logout and redirects to /cursos when clicking sair', async () => {
    const hydratedUser = makeUserWithPlan();

    fetchMock.mockImplementation((input, init) => {
      const path = requestPath(input);
      const method = init?.method ?? 'GET';
      if (path === '/users/me' && method === 'GET') {
        return Promise.resolve(makeJsonResponse(hydratedUser, 200));
      }
      if (path === '/auth/logout' && method === 'POST') {
        return Promise.resolve(makeJsonResponse({ ok: true }, 200));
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

    expect(useAuthSession().isAuthenticated.value).toBe(true);

    const sideTabs = wrapper.getComponent(ProfileSideTabs);
    const buttons = sideTabs.findAll('button.c-profile-tabs__item');
    await buttons[2]?.trigger('click');
    await flushPromises();

    const logoutCall = fetchMock.mock.calls.find(
      ([url, init]) => requestPath(url) === '/auth/logout' && init?.method === 'POST',
    );
    expect(logoutCall).toBeDefined();
    expect(useAuthSession().isAuthenticated.value).toBe(false);
    expect(router.currentRoute.value.path).toBe('/cursos');
  });

  it('renders unauthenticated prompt card with /entrar CTA and skips PATCH on local theme toggle', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        makeJsonResponse(
          { error: { code: 'UNAUTHORIZED', message: 'Authentication required' } },
          401,
        ),
      ),
    );

    const router = createTestRouter();
    await router.push('/perfil/conta');
    await router.isReady();

    const wrapper = mount(ProfilePage, {
      global: { plugins: [router] },
    });
    await flushPromises();

    expect(wrapper.find('.p-profile__auth-prompt').exists()).toBe(true);
    expect(wrapper.find('form.p-profile__account-form').exists()).toBe(false);

    const loginCta = wrapper.get('.p-profile__auth-prompt').getComponent(BaseButton);
    expect(loginCta.props('label')).toBe('Entrar');

    await loginCta.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/entrar');

    await router.push('/perfil/preferencias');
    await flushPromises();

    const pills = wrapper.findAllComponents(ThemeOptionPill);
    await pills[1]?.trigger('click');
    await flushPromises();

    expect(useThemePreference().preference.value).toBe('dark');
    const patchCalls = fetchMock.mock.calls.filter(
      ([url, init]) => requestPath(url) === '/users/me' && init?.method === 'PATCH',
    );
    expect(patchCalls).toHaveLength(0);
  });
});
