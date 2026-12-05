import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import DifficultyBadge from '@/components/atoms/DifficultyBadge.vue';
import QuoteBlock from '@/components/atoms/QuoteBlock.vue';
import AppHeader from '@/components/molecules/AppHeader.vue';
import ContentSwitch from '@/components/molecules/ContentSwitch.vue';
import CourseModuleGroup from '@/components/molecules/CourseModuleGroup.vue';
import LessonListItem from '@/components/molecules/LessonListItem.vue';
import VideoPlayer from '@/components/organisms/VideoPlayer.vue';
import { useAuthSession } from '@/composables/api/useAuthSession';
import { resetPreferredLessonMode } from '@/composables/useLessonModePreference';
import LessonPage from '@/pages/LessonPage.vue';
import type {
  CourseDetailsDto,
  CourseProgressDto,
  CoursesListDto,
  LessonWithCourseDto,
  UserLessonProgressDto,
} from '@/types/api';

const hlsMockState = vi.hoisted(() => ({
  instances: [] as Array<{
    readonly loadSource: ReturnType<typeof vi.fn>;
    readonly attachMedia: ReturnType<typeof vi.fn>;
    readonly destroy: ReturnType<typeof vi.fn>;
    readonly on: ReturnType<typeof vi.fn>;
    currentLevel: number;
  }>,
}));

vi.mock('hls.js', () => {
  const Events = {
    MANIFEST_PARSED: 'hlsManifestParsed',
    LEVEL_SWITCHED: 'hlsLevelSwitched',
    ERROR: 'hlsError',
  } as const;

  const ErrorTypes = {
    NETWORK_ERROR: 'networkError',
    MEDIA_ERROR: 'mediaError',
    OTHER_ERROR: 'otherError',
  } as const;

  const MockHls = vi.fn(() => {
    const instance = {
      loadSource: vi.fn(),
      attachMedia: vi.fn(),
      destroy: vi.fn(),
      on: vi.fn(),
      currentLevel: -1,
    };
    hlsMockState.instances.push(instance);
    return instance;
  });

  Object.assign(MockHls, {
    isSupported: () => true,
    Events,
    ErrorTypes,
  });

  return {
    default: MockHls,
    Events,
    ErrorTypes,
  };
});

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
      { path: '/cursos', component: { template: '<div />' } },
      { path: '/cursos/:courseSlug', component: LessonPage },
      { path: '/aulas/:lessonSlug', component: LessonPage },
      { path: '/planos', component: { template: '<div />' } },
      { path: '/entrar', component: { template: '<div />' } },
      { path: '/perfil/conta', component: { template: '<div />' } },
    ],
  });
}

const sampleCourseList: CoursesListDto = {
  courses: [
    {
      id: 10,
      name: 'Vue Avançado',
      slug: 'vue-avancado',
      description: 'Arquitetura moderna em Vue 3',
      thumbnailUrl: 'https://cdn.example.com/course-cover.jpg',
      categoryIds: [1],
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ],
};

const sampleCourseDetails: CourseDetailsDto = {
  id: 10,
  name: 'Vue Avançado',
  slug: 'vue-avancado',
  description: 'Arquitetura moderna em Vue 3',
  thumbnailUrl: 'https://cdn.example.com/course-cover.jpg',
  categoryIds: [1],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  categories: [{ id: 1, name: 'Frontend' }],
  modules: [
    {
      id: 100,
      title: 'Módulo 1: Fundamentos',
      order: 1,
      lessons: [
        {
          id: 1000,
          title: 'Rascunho Oculto',
          slug: 'rascunho-oculto',
          description: 'Não publicada',
          difficulty: 'fácil',
          videoStatus: 'ready',
          videoDuration: 100,
          readingDuration: 5,
          isFree: false,
          published: false,
          order: 0,
        },
        {
          id: 1001,
          title: 'Aula 1: Introdução',
          slug: 'aula-1',
          description: 'Visão geral do curso e conceitos iniciais.',
          difficulty: 'fácil',
          videoStatus: 'ready',
          videoDuration: 300,
          readingDuration: 6,
          isFree: true,
          published: true,
          order: 1,
        },
        {
          id: 1002,
          title: 'Aula 2: Reatividade',
          slug: 'aula-2',
          description: 'Entenda refs, reactive e efeitos computados.',
          difficulty: 'intermediário',
          videoStatus: 'ready',
          videoDuration: 420,
          readingDuration: 10,
          isFree: false,
          published: true,
          order: 2,
        },
      ],
    },
    {
      id: 200,
      title: 'Módulo 2: Padrões',
      order: 2,
      lessons: [
        {
          id: 1003,
          title: 'Aula 3: Composables',
          slug: 'aula-3',
          description: 'Reuso de estado e efeitos colaterais.',
          difficulty: 'difícil',
          videoStatus: 'ready',
          videoDuration: 540,
          readingDuration: 12,
          isFree: false,
          published: true,
          order: 1,
        },
      ],
    },
  ],
};

const lessonsBySlug: Record<string, LessonWithCourseDto> = {
  'aula-1': {
    id: 1001,
    moduleId: 100,
    courseId: 10,
    title: 'Aula 1: Introdução',
    slug: 'aula-1',
    description: 'Visão geral do curso e conceitos iniciais.',
    difficulty: 'fácil',
    videoStatus: 'ready',
    videoDuration: 300,
    contentBlocks: [
      {
        title: 'Por que Vue 3?',
        body: 'A Composition API traz melhor organização para aplicações médias e grandes.',
        cite: 'Simplicidade é a sofisticação máxima.',
        image: 'https://cdn.example.com/block-1.png',
      },
      {
        title: 'Próximos passos',
        body: 'Configure seu ambiente de desenvolvimento antes de seguir.',
        cite: null,
        image: null,
      },
    ],
    readingDuration: 6,
    isFree: true,
    published: true,
    order: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  'aula-2': {
    id: 1002,
    moduleId: 100,
    courseId: 10,
    title: 'Aula 2: Reatividade',
    slug: 'aula-2',
    description: 'Entenda refs, reactive e efeitos computados.',
    difficulty: 'intermediário',
    videoStatus: 'ready',
    videoDuration: 420,
    contentBlocks: [
      {
        title: 'Sistema de proxies',
        body: 'Proxies interceptam leitura e escrita de propriedades reativas.',
        cite: 'Reatividade explícita torna o fluxo de dados previsível.',
      },
    ],
    readingDuration: 10,
    isFree: false,
    published: true,
    order: 2,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  'aula-3': {
    id: 1003,
    moduleId: 200,
    courseId: 10,
    title: 'Aula 3: Composables',
    slug: 'aula-3',
    description: 'Reuso de estado e efeitos colaterais.',
    difficulty: 'difícil',
    videoStatus: 'ready',
    videoDuration: 540,
    contentBlocks: [],
    readingDuration: 12,
    isFree: false,
    published: true,
    order: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
};

const sampleProgress: CourseProgressDto = {
  courseId: 10,
  totalPublishedLessons: 3,
  completedLessons: 1,
  completionPercentage: 33,
  lessons: [
    {
      lessonId: 1001,
      title: 'Aula 1: Introdução',
      slug: 'aula-1',
      moduleId: 100,
      watchedSeconds: 300,
      completed: true,
      completedAt: '2026-01-02T10:00:00Z',
    },
    {
      lessonId: 1002,
      title: 'Aula 2: Reatividade',
      slug: 'aula-2',
      moduleId: 100,
      watchedSeconds: 45,
      completed: false,
      completedAt: null,
    },
  ],
};

function requestPath(input: RequestInfo | URL): string {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const parsed = new URL(raw, 'http://localhost:3000');
  return parsed.pathname;
}

describe('LessonPage', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    hlsMockState.instances = [];
    resetPreferredLessonMode();
    vi.stubGlobal('fetch', fetchMock);
    useAuthSession().setSessionUser({
      id: 7,
      email: 'ada@example.com',
      username: 'ada',
      profile_picture: null,
      preferences: {},
      role: 'student',
      active: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      active_plan: null,
    });
  });

  afterEach(() => {
    useAuthSession().clearSession();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  function installDefaultApiMock(progressOverride: CourseProgressDto = sampleProgress) {
    fetchMock.mockImplementation((input, init) => {
      const path = requestPath(input);
      const method = (init?.method ?? 'GET').toUpperCase();

      if (path === '/courses' && method === 'GET') {
        return Promise.resolve(makeJsonResponse(sampleCourseList));
      }
      if (path === '/courses/vue-avancado' && method === 'GET') {
        return Promise.resolve(makeJsonResponse(sampleCourseDetails));
      }
      if (path === '/courses/vue-avancado/progress' && method === 'GET') {
        return Promise.resolve(makeJsonResponse(progressOverride));
      }
      if (path.startsWith('/lessons/') && method === 'GET') {
        const slug = decodeURIComponent(path.replace('/lessons/', ''));
        const found = lessonsBySlug[slug];
        if (found !== undefined) {
          return Promise.resolve(makeJsonResponse(found));
        }
        return Promise.resolve(
          makeJsonResponse({ error: { code: 'NOT_FOUND', message: 'Aula não encontrada' } }, 404),
        );
      }
      if (path.endsWith('/complete') && method === 'POST') {
        const lessonId = Number(path.split('/')[2]);
        const dto: UserLessonProgressDto = {
          id: 99,
          userId: 7,
          lessonId,
          watchedSeconds: 45,
          completed: true,
          completedAt: '2026-01-03T12:00:00Z',
          updatedAt: '2026-01-03T12:00:00Z',
        };
        return Promise.resolve(makeJsonResponse(dto));
      }
      if (path.endsWith('/complete') && method === 'DELETE') {
        const lessonId = Number(path.split('/')[2]);
        const dto: UserLessonProgressDto = {
          id: 99,
          userId: 7,
          lessonId,
          watchedSeconds: 45,
          completed: false,
          completedAt: null,
          updatedAt: '2026-01-03T12:01:00Z',
        };
        return Promise.resolve(makeJsonResponse(dto));
      }
      if (path.endsWith('/progress') && method === 'PATCH') {
        const lessonId = Number(path.split('/')[2]);
        const rawBody = typeof init?.body === 'string' ? init.body : '{}';
        const body = JSON.parse(rawBody) as { watched_seconds?: number };
        const dto: UserLessonProgressDto = {
          id: 99,
          userId: 7,
          lessonId,
          watchedSeconds: body.watched_seconds ?? 0,
          completed: false,
          completedAt: null,
          updatedAt: '2026-01-03T12:02:00Z',
        };
        return Promise.resolve(makeJsonResponse(dto));
      }
      return Promise.resolve(makeJsonResponse({}, 404));
    });
  }

  it('loads first published uncompleted lesson when opened by courseSlug and syncs video progress', async () => {
    installDefaultApiMock();
    const router = createTestRouter();
    await router.push('/cursos/vue-avancado');
    await router.isReady();

    const wrapper = mount(LessonPage, {
      global: { plugins: [router] },
    });
    await flushPromises();

    const header = wrapper.getComponent(AppHeader);
    expect(header.props('title')).toBe('Vue Avançado');
    expect(header.props('subtitle')).toBe('Aula 2: Reatividade');

    const player = wrapper.getComponent(VideoPlayer);
    expect(player.props('src')).toBe('http://localhost:3000/lessons/aula-2/stream/master.m3u8');
    expect(player.props('initialSeekSeconds')).toBe(45);
    expect(player.props('title')).toBe('Aula 2: Reatividade');

    const moduleGroups = wrapper.findAllComponents(CourseModuleGroup);
    expect(moduleGroups).toHaveLength(2);
    expect(moduleGroups[0]?.props('layout')).toBe('one-column');
    expect(moduleGroups[0]?.props('activeLessonSlug')).toBe('aula-2');

    const renderedItems = wrapper.findAllComponents(LessonListItem);
    expect(renderedItems.map((item) => item.props('slug'))).toEqual(['aula-1', 'aula-2', 'aula-3']);
    expect(renderedItems[0]?.props('completed')).toBe(true);
    expect(renderedItems[1]?.props('completed')).toBe(false);

    player.vm.$emit('progressUpdate', 72.9);
    await flushPromises();

    const patchCall = fetchMock.mock.calls.find(([url, init]) => {
      return requestPath(url) === '/lessons/1002/progress' && init?.method === 'PATCH';
    });
    expect(patchCall).toBeDefined();
    const patchBody = typeof patchCall?.[1]?.body === 'string' ? patchCall[1].body : '{}';
    expect(JSON.parse(patchBody)).toEqual({ watched_seconds: 72 });

    wrapper.unmount();
  });

  it('loads by lessonSlug, resolves course syllabus, and switches between video and text modes', async () => {
    installDefaultApiMock();
    const router = createTestRouter();
    await router.push('/aulas/aula-1');
    await router.isReady();

    const wrapper = mount(LessonPage, {
      global: { plugins: [router] },
    });
    await flushPromises();

    const header = wrapper.getComponent(AppHeader);
    expect(header.props('title')).toBe('Vue Avançado');
    expect(header.props('subtitle')).toBe('Aula 1: Introdução');
    expect(wrapper.findComponent(VideoPlayer).exists()).toBe(true);
    expect(wrapper.findComponent(QuoteBlock).exists()).toBe(false);

    const contentSwitch = wrapper.getComponent(ContentSwitch);
    expect(contentSwitch.props('modelValue')).toBe('video');

    const tabs = contentSwitch.findAll('button');
    await tabs[1]?.trigger('click');
    await nextTick();

    expect(wrapper.findComponent(VideoPlayer).exists()).toBe(false);
    const textWorkspace = wrapper.get('.p-lesson__text-workspace');
    expect(textWorkspace.get('h1').text()).toBe('Aula 1: Introdução');
    expect(textWorkspace.getComponent(DifficultyBadge).props('difficulty')).toBe('fácil');
    expect(textWorkspace.text()).toContain('descrição da aula');
    expect(textWorkspace.text()).toContain('Visão geral do curso e conceitos iniciais.');
    expect(textWorkspace.get('.p-lesson__cover-image').attributes('src')).toBe(
      'https://cdn.example.com/course-cover.jpg',
    );
    expect(textWorkspace.text()).toContain('Conteúdo');
    expect(textWorkspace.text()).toContain('Por que Vue 3?');
    expect(textWorkspace.text()).toContain(
      'A Composition API traz melhor organização para aplicações médias e grandes.',
    );
    expect(textWorkspace.get('.p-lesson__block-image').attributes('src')).toBe(
      'https://cdn.example.com/block-1.png',
    );

    const quotes = wrapper.findAllComponents(QuoteBlock);
    expect(quotes).toHaveLength(1);
    expect(quotes[0]?.props('text')).toBe('Simplicidade é a sofisticação máxima.');

    const textModuleGroups = wrapper.findAllComponents(CourseModuleGroup);
    expect(textModuleGroups).toHaveLength(2);
    expect(textModuleGroups[0]?.props('layout')).toBe('default');

    await tabs[0]?.trigger('click');
    await nextTick();
    expect(wrapper.findComponent(VideoPlayer).exists()).toBe(true);
    expect(wrapper.find('.p-lesson__text-workspace').exists()).toBe(false);

    wrapper.unmount();
  });

  it('toggles completion with POST and DELETE /lessons/:id/complete and updates UI state', async () => {
    installDefaultApiMock();
    const router = createTestRouter();
    await router.push('/aulas/aula-2');
    await router.isReady();

    const wrapper = mount(LessonPage, {
      global: { plugins: [router] },
    });
    await flushPromises();

    const findCompleteButton = () =>
      wrapper
        .findAll('.p-lesson__actions button')
        .find((btn) => btn.text().includes('marcar como concluído') || btn.text().includes('concluída'));

    const initialBtn = findCompleteButton();
    expect(initialBtn?.text()).toContain('marcar como concluído');

    await initialBtn?.trigger('click');
    await flushPromises();

    expect(
      fetchMock.mock.calls.some(
        ([url, init]) => requestPath(url) === '/lessons/1002/complete' && init?.method === 'POST',
      ),
    ).toBe(true);
    expect(findCompleteButton()?.text()).toContain('concluída');
    expect(wrapper.findAllComponents(LessonListItem)[1]?.props('completed')).toBe(true);

    await findCompleteButton()?.trigger('click');
    await flushPromises();

    expect(
      fetchMock.mock.calls.some(
        ([url, init]) => requestPath(url) === '/lessons/1002/complete' && init?.method === 'DELETE',
      ),
    ).toBe(true);
    expect(findCompleteButton()?.text()).toContain('marcar como concluído');
    expect(wrapper.findAllComponents(LessonListItem)[1]?.props('completed')).toBe(false);

    wrapper.unmount();
  });

  it('navigates between lessons with anterior, próximo, and sidebar clicks', async () => {
    installDefaultApiMock();
    const router = createTestRouter();
    await router.push('/aulas/aula-1');
    await router.isReady();

    const wrapper = mount(LessonPage, {
      global: { plugins: [router] },
    });
    await flushPromises();

    const getNavButtons = () => {
      const buttons = wrapper.findAll('.p-lesson__actions button');
      return {
        prev: buttons.find((btn) => btn.text().includes('anterior')),
        next: buttons.find((btn) => btn.text().includes('próximo')),
      };
    };

    expect(getNavButtons().prev?.attributes('disabled')).toBeDefined();
    expect(getNavButtons().next?.attributes('disabled')).toBeUndefined();

    await getNavButtons().next?.trigger('click');
    await flushPromises();

    expect(router.currentRoute.value.fullPath).toBe('/aulas/aula-2');
    expect(wrapper.getComponent(AppHeader).props('subtitle')).toBe('Aula 2: Reatividade');
    expect(getNavButtons().prev?.attributes('disabled')).toBeUndefined();
    expect(getNavButtons().next?.attributes('disabled')).toBeUndefined();

    const sidebarItems = wrapper.findAllComponents(LessonListItem);
    await sidebarItems[2]?.trigger('click');
    await flushPromises();

    expect(router.currentRoute.value.fullPath).toBe('/aulas/aula-3');
    expect(wrapper.getComponent(AppHeader).props('subtitle')).toBe('Aula 3: Composables');
    expect(getNavButtons().next?.attributes('disabled')).toBeDefined();

    await getNavButtons().prev?.trigger('click');
    await flushPromises();

    expect(router.currentRoute.value.fullPath).toBe('/aulas/aula-2');
    expect(wrapper.getComponent(AppHeader).props('subtitle')).toBe('Aula 2: Reatividade');

    wrapper.unmount();
  });

  it('renders 403 paywall prompt with /planos and /entrar links and handles 404 state', async () => {
    fetchMock.mockImplementation((input) => {
      const path = requestPath(input);
      if (path === '/lessons/aula-premium') {
        return Promise.resolve(
          makeJsonResponse(
            {
              error: {
                code: 'FORBIDDEN',
                message: 'Assine um plano para acessar esta aula.',
              },
            },
            403,
          ),
        );
      }
      return Promise.resolve(
        makeJsonResponse(
          {
            error: {
              code: 'NOT_FOUND',
              message: 'Aula não encontrada.',
            },
          },
          404,
        ),
      );
    });

    const router = createTestRouter();
    await router.push('/aulas/aula-premium');
    await router.isReady();

    const wrapper = mount(LessonPage, {
      global: { plugins: [router] },
    });
    await flushPromises();

    const restrictedCard = wrapper.get('.p-lesson__state-card.is-restricted');
    expect(restrictedCard.text()).toContain('Conteúdo exclusivo para assinantes');
    const hrefs = restrictedCard.findAll('a').map((link) => link.attributes('href'));
    expect(hrefs).toContain('/planos');
    expect(hrefs).toContain('/entrar');

    await router.push('/aulas/aula-inexistente');
    await flushPromises();

    const notFoundCard = wrapper.get('.p-lesson__state-card.is-not-found');
    expect(notFoundCard.text()).toContain('Aula não encontrada');
    expect(notFoundCard.get('a').attributes('href')).toBe('/cursos');

    wrapper.unmount();
  });

  it('preserves text/video mode and lesson completion status across lesson navigation', async () => {
    const completedSet = new Set<number>();

    fetchMock.mockImplementation((input, init) => {
      const path = requestPath(input);
      const method = (init?.method ?? 'GET').toUpperCase();

      if (path === '/courses' && method === 'GET') {
        return Promise.resolve(makeJsonResponse(sampleCourseList));
      }
      if (path === '/courses/vue-avancado' && method === 'GET') {
        return Promise.resolve(makeJsonResponse(sampleCourseDetails));
      }
      if (path === '/courses/vue-avancado/progress' && method === 'GET') {
        const dynamicProgress: CourseProgressDto = {
          courseId: 10,
          totalPublishedLessons: 3,
          completedLessons: completedSet.size,
          completionPercentage: Math.round((completedSet.size / 3) * 100),
          lessons: [1001, 1002, 1003].map((id, idx) => ({
            lessonId: id,
            title: `Aula ${idx + 1}`,
            slug: `aula-${idx + 1}`,
            moduleId: idx < 2 ? 100 : 101,
            watchedSeconds: 0,
            completed: completedSet.has(id),
            completedAt: completedSet.has(id) ? '2026-01-02T10:00:00Z' : null,
          })),
        };
        return Promise.resolve(makeJsonResponse(dynamicProgress));
      }
      if (path.startsWith('/lessons/') && method === 'GET') {
        const slug = decodeURIComponent(path.replace('/lessons/', ''));
        const found = lessonsBySlug[slug];
        if (found !== undefined) {
          return Promise.resolve(makeJsonResponse(found));
        }
      }
      if (path.endsWith('/complete') && method === 'POST') {
        const match = /\/lessons\/(\d+)\/complete/.exec(path);
        const lessonId = Number(match?.[1] ?? 0);
        completedSet.add(lessonId);
        return Promise.resolve(
          makeJsonResponse({
            id: 1,
            userId: 7,
            lessonId,
            watchedSeconds: 0,
            completed: true,
            completedAt: '2026-01-02T10:00:00Z',
            updatedAt: '2026-01-02T10:00:00Z',
          } satisfies UserLessonProgressDto),
        );
      }
      return Promise.resolve(makeJsonResponse({}, 404));
    });

    const router = createTestRouter();
    await router.push('/aulas/aula-1');
    await router.isReady();

    const wrapper = mount(LessonPage, {
      global: { plugins: [router] },
    });
    await flushPromises();

    const completeBtn = wrapper
      .findAll('.p-lesson__actions button')
      .find((btn) => btn.text().includes('marcar como concluído'));
    expect(completeBtn).toBeDefined();
    await completeBtn?.trigger('click');
    await flushPromises();

    const modeTabs = wrapper.getComponent(ContentSwitch).findAll('button');
    await modeTabs[1]?.trigger('click');
    await nextTick();
    expect(wrapper.getComponent(ContentSwitch).props('modelValue')).toBe('text');

    const nextBtn = wrapper
      .findAll('.p-lesson__actions button')
      .find((btn) => btn.text().includes('próximo'));
    await nextBtn?.trigger('click');
    await flushPromises();

    expect(router.currentRoute.value.fullPath).toBe('/aulas/aula-2');
    expect(wrapper.getComponent(ContentSwitch).props('modelValue')).toBe('text');
    expect(wrapper.find('.p-lesson__text-workspace').exists()).toBe(true);
    expect(wrapper.findAllComponents(LessonListItem)[0]?.props('completed')).toBe(true);

    const videoTabs = wrapper.getComponent(ContentSwitch).findAll('button');
    await videoTabs[0]?.trigger('click');
    await nextTick();
    expect(wrapper.getComponent(ContentSwitch).props('modelValue')).toBe('video');

    const prevBtn = wrapper
      .findAll('.p-lesson__actions button')
      .find((btn) => btn.text().includes('anterior'));
    await prevBtn?.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe('/aulas/aula-1');
    expect(wrapper.getComponent(ContentSwitch).props('modelValue')).toBe('video');
    const persistedBtn = wrapper
      .findAll('.p-lesson__actions button')
      .find((btn) => btn.text().includes('concluída'));
    expect(persistedBtn).toBeDefined();

    wrapper.unmount();
  });
});
