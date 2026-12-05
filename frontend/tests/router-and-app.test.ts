import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory } from 'vue-router';
import App from '@/App.vue';
import { useAuthSession } from '@/composables/api';
import { THEME_STORAGE_KEY } from '@/composables/theme/useThemePreference';
import { createAppRouter } from '@/router';

const jsonResponse = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('App router and application shell', () => {
  const session = useAuthSession();

  beforeEach(() => {
    session.clearSession();
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('redirects root path to /cursos and renders catalog', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/users/me')) {
        return Promise.resolve(jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'No auth' } }, 401));
      }
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'No refresh' } }, 401));
      }
      if (url.endsWith('/categories')) {
        return Promise.resolve(jsonResponse({ categories: [] }));
      }
      if (url.includes('/courses')) {
        return Promise.resolve(jsonResponse({ courses: [] }));
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    const router = createAppRouter(createMemoryHistory());
    await router.push('/');
    await router.isReady();

    const wrapper = mount(App, {
      global: { plugins: [router] },
    });
    await flushPromises();

    expect(router.currentRoute.value.path).toBe('/cursos');
    expect(wrapper.find('.p-courses').exists()).toBe(true);
  });

  it('resolves /planos and redirects /perfil to /perfil/conta while syncing saved theme', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/users/me')) {
        return Promise.resolve(
          jsonResponse({
            id: 1,
            email: 'aluno@example.com',
            username: 'aluno',
            profile_picture: null,
            preferences: { theme: 'dark' },
            role: 'student',
            active: true,
            created_at: '2026-12-01T10:00:00.000-03:00',
            updated_at: '2026-12-01T10:00:00.000-03:00',
            active_plan: null,
          }),
        );
      }
      if (url.endsWith('/plans')) {
        return Promise.resolve(jsonResponse([]));
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    const router = createAppRouter(createMemoryHistory());
    await router.push('/planos');
    await router.isReady();

    const wrapper = mount(App, {
      global: { plugins: [router] },
    });
    await flushPromises();

    expect(wrapper.find('.p-plans').exists()).toBe(true);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    await router.push('/perfil');
    await flushPromises();

    expect(router.currentRoute.value.path).toBe('/perfil/conta');
    expect(wrapper.find('.p-profile').exists()).toBe(true);
  });

  it('allows temporary login at /entrar and navigates to /cursos', async () => {
    const userDto = {
      id: 2,
      email: 'timmy@example.com',
      username: 'timmy',
      profile_picture: null,
      preferences: {},
      role: 'student',
      active: true,
      created_at: '2026-12-01T10:00:00.000-03:00',
      updated_at: '2026-12-01T10:00:00.000-03:00',
    };

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/auth/login') && init?.method === 'POST') {
        return Promise.resolve(
          jsonResponse({
            user: userDto,
            access_token: 'jwt-token',
            refresh_token: 'refresh-token',
          }),
        );
      }
      if (url.endsWith('/users/me')) {
        return Promise.resolve(jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'No auth' } }, 401));
      }
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'No refresh' } }, 401));
      }
      if (url.endsWith('/categories')) {
        return Promise.resolve(jsonResponse({ categories: [] }));
      }
      if (url.includes('/courses')) {
        return Promise.resolve(jsonResponse({ courses: [] }));
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    const router = createAppRouter(createMemoryHistory());
    await router.push('/entrar');
    await router.isReady();

    const wrapper = mount(App, {
      global: { plugins: [router] },
    });
    await flushPromises();

    const switchTrack = wrapper.get('.p-access__switch .c-content-switch__overlay');
    expect(switchTrack.attributes('style')).toContain('clip-path');
    const switchButtons = wrapper.findAll('.p-access__switch .c-segmented-tab');
    expect(switchButtons.map((btn) => btn.text())).toEqual(['entrar', 'criar conta']);

    const inputs = wrapper.findAll('input');
    expect(inputs.length).toBeGreaterThanOrEqual(2);
    await inputs[0]?.setValue('timmy@example.com');
    await inputs[1]?.setValue('password123');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(router.currentRoute.value.path).toBe('/cursos');
    expect(session.user.value?.username).toBe('timmy');
  });

  it('guards /admin/* routes for guests and students and allows admins onto admin pages', async () => {
    const adminUserDto = {
      id: 1,
      email: 'admin@example.com',
      username: 'admin_user',
      profile_picture: null,
      preferences: {},
      role: 'admin' as const,
      active: true,
      created_at: '2026-12-01T10:00:00.000-03:00',
      updated_at: '2026-12-01T10:00:00.000-03:00',
      active_plan: null,
    };
    let currentMockMe: typeof adminUserDto | null = null;

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/users/me')) {
        if (currentMockMe !== null) {
          return Promise.resolve(jsonResponse(currentMockMe));
        }
        return Promise.resolve(
          jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'No auth' } }, 401),
        );
      }
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(
          jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'No refresh' } }, 401),
        );
      }
      if (url.endsWith('/plans')) {
        return Promise.resolve(jsonResponse([]));
      }
      if (url.endsWith('/categories')) {
        return Promise.resolve(jsonResponse({ categories: [] }));
      }
      if (url.includes('/courses/vue-3/modules')) {
        return Promise.resolve(jsonResponse({ modules: [] }));
      }
      if (url.endsWith('/courses/vue-3')) {
        return Promise.resolve(
          jsonResponse({
            id: 1,
            name: 'Vue 3',
            slug: 'vue-3',
            description: 'Curso Vue',
            thumbnailUrl: null,
            categoryIds: [],
            categories: [],
            modules: [],
            createdAt: '2026-12-01T10:00:00.000-03:00',
            updatedAt: '2026-12-01T10:00:00.000-03:00',
          }),
        );
      }
      if (url.includes('/courses')) {
        return Promise.resolve(jsonResponse({ courses: [] }));
      }
      if (url.includes('/users')) {
        return Promise.resolve(
          jsonResponse({ items: [], total: 0, page: 1, limit: 12, total_pages: 0 }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    const guestRouter = createAppRouter(createMemoryHistory());
    await guestRouter.push('/admin/cursos');
    await guestRouter.isReady();
    expect(guestRouter.currentRoute.value.path).toBe('/entrar');

    session.setSessionUser({
      id: 9,
      email: 'student@example.com',
      username: 'student_user',
      profile_picture: null,
      preferences: {},
      role: 'student',
      active: true,
      created_at: '2026-12-01T10:00:00.000-03:00',
      updated_at: '2026-12-01T10:00:00.000-03:00',
      active_plan: null,
    });
    const studentRouter = createAppRouter(createMemoryHistory());
    await studentRouter.push('/admin/planos');
    await studentRouter.isReady();
    expect(studentRouter.currentRoute.value.path).toBe('/cursos');

    currentMockMe = adminUserDto;
    session.setSessionUser(adminUserDto);

    const adminRouter = createAppRouter(createMemoryHistory());
    await adminRouter.push('/admin');
    await adminRouter.isReady();
    expect(adminRouter.currentRoute.value.path).toBe('/admin/cursos');

    const wrapper = mount(App, {
      global: { plugins: [adminRouter] },
    });
    await flushPromises();

    expect(adminRouter.currentRoute.value.name).toBe('admin-courses');
    await adminRouter.push('/admin/planos');
    await flushPromises();
    expect(adminRouter.currentRoute.value.name).toBe('admin-plans');

    await adminRouter.push('/admin/cursos/novo');
    await flushPromises();
    expect(adminRouter.currentRoute.value.name).toBe('admin-course-create');

    await adminRouter.push('/admin/cursos/vue-3');
    await flushPromises();
    expect(adminRouter.currentRoute.value.name).toBe('admin-course-edit');

    await adminRouter.push('/admin/modulos/5/aulas/nova');
    await flushPromises();
    expect(adminRouter.currentRoute.value.name).toBe('admin-lesson-create');

    await adminRouter.push('/admin/aulas/aula-1');
    await flushPromises();
    expect(adminRouter.currentRoute.value.name).toBe('admin-lesson-edit');

    await adminRouter.push('/admin/alunos');
    await flushPromises();
    expect(adminRouter.currentRoute.value.name).toBe('admin-students');

    wrapper.unmount();
  });
});
