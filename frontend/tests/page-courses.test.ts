import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/composables/api';
import CoursesCatalogPage from '@/pages/CoursesCatalogPage.vue';
import type {
  CategoriesListDto,
  CourseDetailsDto,
  CourseDto,
  CourseProgressDto,
  CoursesListDto,
  UserWithActivePlanDto,
} from '@/types/api';

const makeJsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const makeCategories = (): CategoriesListDto => ({
  categories: [
    {
      id: 1,
      name: 'Frontend',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 2,
      name: 'Backend',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ],
});

const makeCourses = (): readonly CourseDto[] => [
  {
    id: 10,
    name: 'Vue 3 Moderno',
    slug: 'vue-3-moderno',
    description: 'Reatividade e composição escalável.',
    thumbnailUrl: 'https://cdn.example.com/vue.png',
    categoryIds: [1],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 20,
    name: 'Node com TypeScript',
    slug: 'node-com-typescript',
    description: 'APIs tipadas e resilientes.',
    thumbnailUrl: null,
    categoryIds: [2],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

const makeUser = (overrides: Partial<UserWithActivePlanDto> = {}): UserWithActivePlanDto => ({
  id: 7,
  email: 'ada@example.com',
  username: 'Ada Lovelace',
  profile_picture: 'https://cdn.example.com/ada.png',
  preferences: {},
  role: 'student',
  active: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  active_plan: {
    id: 1,
    user_id: 7,
    plan_id: 2,
    plan_name: 'Plano Pro',
    payment_value: 9900,
    created_at: '2026-01-01T00:00:00Z',
    expires_at: '2026-12-31T23:59:59Z',
  },
  ...overrides,
});

function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', redirect: '/cursos' },
      { path: '/cursos', component: { template: '<div />' } },
      { path: '/cursos/:slug', component: { template: '<div />' } },
      { path: '/aulas/:slug', component: { template: '<div />' } },
      { path: '/planos', component: { template: '<div />' } },
      { path: '/entrar', component: { template: '<div />' } },
      { path: '/perfil/conta', component: { template: '<div />' } },
    ],
  });
}

function getRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

describe('CoursesCatalogPage', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    useAuthSession().clearSession();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    useAuthSession().clearSession();
  });

  it('renders initial catalog and categories for guest user and navigates on ver curso click', async () => {
    const courses = makeCourses();
    fetchMock.mockImplementation((input) => {
      const url = getRequestUrl(input);
      if (url.endsWith('/categories')) {
        return Promise.resolve(makeJsonResponse(makeCategories()));
      }
      if (url.endsWith('/courses')) {
        const body: CoursesListDto = { courses };
        return Promise.resolve(makeJsonResponse(body));
      }
      return Promise.resolve(makeJsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404));
    });

    const router = createTestRouter();
    await router.push('/cursos');
    await router.isReady();
    const pushSpy = vi.spyOn(router, 'push');

    const wrapper = mount(CoursesCatalogPage, {
      global: { plugins: [router] },
    });

    await flushPromises();

    expect(wrapper.find('.p-courses').exists()).toBe(true);
    expect(wrapper.get('.c-app-header__title').text()).toBe('Plataforma de Cursos');
    expect(wrapper.get('.c-app-header__subtitle').text()).toBe('Catálogo aberto');
    expect(wrapper.find('.c-app-header__login-link').exists()).toBe(true);
    expect(wrapper.find('.c-continue-card').exists()).toBe(false);

    const filterChips = wrapper.findAll('.p-courses__filters .c-tag-chip');
    expect(filterChips.map((chip) => chip.text())).toEqual(['Todas', 'Frontend', 'Backend']);
    expect(filterChips[0]?.classes()).toContain('is-active');

    const courseCards = wrapper.findAll('.c-course-card');
    expect(courseCards).toHaveLength(2);
    expect(courseCards[0]?.get('.c-course-card__title').text()).toBe('Vue 3 Moderno');
    expect(courseCards[0]?.findAll('.c-course-card__categories .c-tag-chip').map((c) => c.text())).toEqual([
      'Frontend',
    ]);
    expect(courseCards[1]?.get('.c-course-card__title').text()).toBe('Node com TypeScript');
    expect(courseCards[1]?.findAll('.c-course-card__categories .c-tag-chip').map((c) => c.text())).toEqual([
      'Backend',
    ]);

    await courseCards[0]?.get('button.c-course-card__cta').trigger('click');
    expect(pushSpy).toHaveBeenCalledWith('/cursos/vue-3-moderno');
  });

  it('filters catalog when clicking category TagChip and resets when clicking Todas', async () => {
    const allCourses = makeCourses();
    const backendCourses = [allCourses[1]];
    fetchMock.mockImplementation((input) => {
      const url = getRequestUrl(input);
      if (url.endsWith('/categories')) {
        return Promise.resolve(makeJsonResponse(makeCategories()));
      }
      if (url.includes('/courses?category_id=2')) {
        return Promise.resolve(makeJsonResponse({ courses: backendCourses }));
      }
      if (url.endsWith('/courses')) {
        return Promise.resolve(makeJsonResponse({ courses: allCourses }));
      }
      return Promise.resolve(makeJsonResponse({ courses: [] }));
    });

    const router = createTestRouter();
    await router.push('/cursos');
    await router.isReady();

    const wrapper = mount(CoursesCatalogPage, {
      global: { plugins: [router] },
    });

    await flushPromises();

    const filterChips = wrapper.findAll('.p-courses__filters .c-tag-chip');
    await filterChips[2]?.trigger('click');
    await flushPromises();

    expect(filterChips[2]?.classes()).toContain('is-active');
    expect(filterChips[0]?.classes()).not.toContain('is-active');
    expect(fetchMock.mock.calls.some(([input]) => getRequestUrl(input).includes('/courses?category_id=2'))).toBe(
      true,
    );

    const filteredCards = wrapper.findAll('.c-course-card');
    expect(filteredCards).toHaveLength(1);
    expect(filteredCards[0]?.get('.c-course-card__title').text()).toBe('Node com TypeScript');

    await filterChips[0]?.trigger('click');
    await flushPromises();

    expect(filterChips[0]?.classes()).toContain('is-active');
    expect(wrapper.findAll('.c-course-card')).toHaveLength(2);
  });

  it('debounces search input and queries useGetCourses with search param', async () => {
    vi.useFakeTimers();

    const allCourses = makeCourses();
    fetchMock.mockImplementation((input) => {
      const url = getRequestUrl(input);
      if (url.endsWith('/categories')) {
        return Promise.resolve(makeJsonResponse(makeCategories()));
      }
      if (url.includes('/courses?search=vue')) {
        return Promise.resolve(makeJsonResponse({ courses: [allCourses[0]] }));
      }
      if (url.endsWith('/courses')) {
        return Promise.resolve(makeJsonResponse({ courses: allCourses }));
      }
      return Promise.resolve(makeJsonResponse({ courses: [] }));
    });

    const router = createTestRouter();
    await router.push('/cursos');
    await router.isReady();

    const wrapper = mount(CoursesCatalogPage, {
      global: { plugins: [router] },
    });

    await flushPromises();

    const searchInput = wrapper.get('input[type="search"]');
    await searchInput.setValue('vue');

    expect(fetchMock.mock.calls.some(([input]) => getRequestUrl(input).includes('search=vue'))).toBe(false);

    await vi.advanceTimersByTimeAsync(300);
    await flushPromises();

    expect(fetchMock.mock.calls.some(([input]) => getRequestUrl(input).includes('/courses?search=vue'))).toBe(
      true,
    );
    const cards = wrapper.findAll('.c-course-card');
    expect(cards).toHaveLength(1);
    expect(cards[0]?.get('.c-course-card__title').text()).toBe('Vue 3 Moderno');
  });

  it('resolves first in-progress lesson for authenticated user and navigates from ContinueCourseCard', async () => {
    const courses = makeCourses();
    const secondCourse = courses[1];
    if (secondCourse === undefined) {
      throw new Error('Expected second course fixture');
    }
    useAuthSession().setSessionUser(makeUser());

    const notStartedProgress: CourseProgressDto = {
      courseId: 10,
      totalPublishedLessons: 2,
      completedLessons: 0,
      completionPercentage: 0,
      lessons: [
        {
          lessonId: 101,
          title: 'Introdução ao Vue',
          slug: 'introducao-ao-vue',
          moduleId: 1,
          watchedSeconds: 0,
          completed: false,
          completedAt: null,
        },
      ],
    };

    const inProgressCourseProgress: CourseProgressDto = {
      courseId: 20,
      totalPublishedLessons: 2,
      completedLessons: 1,
      completionPercentage: 50,
      lessons: [
        {
          lessonId: 201,
          title: 'Configurando Node',
          slug: 'configurando-node',
          moduleId: 2,
          watchedSeconds: 180,
          completed: true,
          completedAt: '2026-01-02T00:00:00Z',
        },
        {
          lessonId: 202,
          title: 'Rotas com Fastify',
          slug: 'rotas-com-fastify',
          moduleId: 2,
          watchedSeconds: 45,
          completed: false,
          completedAt: null,
        },
      ],
    };

    const nodeCourseDetails: CourseDetailsDto = {
      ...secondCourse,
      categories: [{ id: 2, name: 'Backend' }],
      modules: [
        {
          id: 2,
          title: 'Fundamentos',
          order: 1,
          lessons: [
            {
              id: 201,
              title: 'Configurando Node',
              slug: 'configurando-node',
              description: 'Setup inicial do projeto.',
              difficulty: 'easy',
              videoStatus: 'ready',
              videoDuration: 180,
              readingDuration: 5,
              isFree: true,
              published: true,
              order: 1,
            },
            {
              id: 202,
              title: 'Rotas com Fastify',
              slug: 'rotas-com-fastify',
              description: 'Crie endpoints HTTP com validação de schema.',
              difficulty: 'medium',
              videoStatus: 'ready',
              videoDuration: 300,
              readingDuration: 8,
              isFree: false,
              published: true,
              order: 2,
            },
          ],
        },
      ],
    };

    fetchMock.mockImplementation((input) => {
      const url = getRequestUrl(input);
      if (url.endsWith('/categories')) {
        return Promise.resolve(makeJsonResponse(makeCategories()));
      }
      if (url.endsWith('/courses')) {
        return Promise.resolve(makeJsonResponse({ courses }));
      }
      if (url.endsWith('/courses/vue-3-moderno/progress')) {
        return Promise.resolve(makeJsonResponse(notStartedProgress));
      }
      if (url.endsWith('/courses/node-com-typescript/progress')) {
        return Promise.resolve(makeJsonResponse(inProgressCourseProgress));
      }
      if (url.endsWith('/courses/node-com-typescript')) {
        return Promise.resolve(makeJsonResponse(nodeCourseDetails));
      }
      return Promise.resolve(makeJsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404));
    });

    const router = createTestRouter();
    await router.push('/cursos');
    await router.isReady();
    const pushSpy = vi.spyOn(router, 'push');

    const wrapper = mount(CoursesCatalogPage, {
      global: { plugins: [router] },
    });

    await flushPromises();

    expect(wrapper.get('.c-app-header__title').text()).toBe('Ada Lovelace');
    expect(wrapper.get('.c-app-header__subtitle').text()).toBe('Plano Pro');
    expect(wrapper.find('.c-app-header__login-link').exists()).toBe(false);

    const continueCard = wrapper.get('.c-continue-card');
    expect(continueCard.text()).toContain('Continuar Estudando - Node com TypeScript');
    expect(continueCard.get('.c-continue-card__lesson-chip').text()).toBe('Rotas com Fastify');
    expect(continueCard.get('.c-continue-card__description').text()).toBe(
      'Crie endpoints HTTP com validação de schema.',
    );
    expect(continueCard.get('[role="progressbar"]').attributes('aria-valuenow')).toBe('50');

    await continueCard.get('button.c-continue-card__cta').trigger('click');
    expect(pushSpy).toHaveBeenCalledWith('/aulas/rotas-com-fastify');
  });

  it('renders loading skeletons, empty catalog state with clear filters, and error state with retry', async () => {
    let deferredCoursesResolve: ((res: Response) => void) | undefined;
    let shouldWaitInitialCourses = true;
    let shouldFailCourses = true;
    const courses = makeCourses();

    fetchMock.mockImplementation((input) => {
      const url = getRequestUrl(input);
      if (url.endsWith('/categories')) {
        return Promise.resolve(makeJsonResponse(makeCategories()));
      }
      if (url.includes('/courses?category_id=1')) {
        return Promise.resolve(makeJsonResponse({ courses: [] }));
      }
      if (url.endsWith('/courses')) {
        if (shouldWaitInitialCourses) {
          shouldWaitInitialCourses = false;
          return new Promise<Response>((resolve) => {
            deferredCoursesResolve = resolve;
          });
        }
        if (shouldFailCourses) {
          return Promise.resolve(
            makeJsonResponse(
              { error: { code: 'SERVER_ERROR', message: 'Falha ao carregar catálogo' } },
              500,
            ),
          );
        }
        return Promise.resolve(makeJsonResponse({ courses }));
      }
      return Promise.resolve(makeJsonResponse({ courses: [] }));
    });

    const router = createTestRouter();
    await router.push('/cursos');
    await router.isReady();

    const wrapper = mount(CoursesCatalogPage, {
      global: { plugins: [router] },
    });

    await flushPromises();

    expect(wrapper.findAll('.p-courses__skeleton-card')).toHaveLength(3);
    expect(wrapper.get('.p-courses__grid--skeleton').attributes('aria-busy')).toBe('true');

    deferredCoursesResolve?.(
      makeJsonResponse(
        { error: { code: 'SERVER_ERROR', message: 'Falha ao carregar catálogo' } },
        500,
      ),
    );
    await flushPromises();

    const errorAlert = wrapper.get('[role="alert"]');
    expect(errorAlert.text()).toContain('Não foi possível carregar os cursos');
    expect(errorAlert.text()).toContain('Falha ao carregar catálogo');

    shouldFailCourses = false;
    await errorAlert.get('button.c-button').trigger('click');
    await flushPromises();

    expect(wrapper.findAll('.c-course-card')).toHaveLength(2);

    const filterChips = wrapper.findAll('.p-courses__filters .c-tag-chip');
    await filterChips[1]?.trigger('click');
    await flushPromises();

    const emptyState = wrapper.get('.p-courses__feedback--empty');
    expect(emptyState.text()).toContain('Nenhum curso encontrado');
    await emptyState.get('button.c-button').trigger('click');
    await flushPromises();

    expect(wrapper.findAll('.c-course-card')).toHaveLength(2);
  });
});
