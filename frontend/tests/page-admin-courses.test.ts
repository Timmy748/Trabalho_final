import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import BaseButton from '@/components/atoms/BaseButton.vue';
import BaseInput from '@/components/atoms/BaseInput.vue';
import BaseTextarea from '@/components/atoms/BaseTextarea.vue';
import TagChip from '@/components/atoms/TagChip.vue';
import AvatarDropzone from '@/components/molecules/AvatarDropzone.vue';
import CourseCard from '@/components/molecules/CourseCard.vue';
import CourseSubTabs from '@/components/molecules/CourseSubTabs.vue';
import { useAuthSession } from '@/composables/api';
import AdminCourseCreatePage from '@/pages/AdminCourseCreatePage.vue';
import AdminCourseEditPage from '@/pages/AdminCourseEditPage.vue';
import AdminCoursesPage from '@/pages/AdminCoursesPage.vue';
import type {
  CategoryDto,
  CourseDetailsDto,
  CourseDto,
  ModuleDto,
  UserWithActivePlanDto,
} from '@/types/api';

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeAdminUser(overrides: Partial<UserWithActivePlanDto> = {}): UserWithActivePlanDto {
  return {
    id: 1,
    email: 'admin@example.com',
    username: 'admin',
    profile_picture: null,
    preferences: { theme: 'light' },
    role: 'admin',
    active: true,
    created_at: '2026-01-01T00:00:00-03:00',
    updated_at: '2026-01-01T00:00:00-03:00',
    active_plan: null,
    ...overrides,
  };
}

function makeCategory(overrides: Partial<CategoryDto> = {}): CategoryDto {
  return {
    id: 1,
    name: 'Front-end',
    createdAt: '2026-01-01T00:00:00-03:00',
    updatedAt: '2026-01-01T00:00:00-03:00',
    ...overrides,
  };
}

function makeCourse(overrides: Partial<CourseDto> = {}): CourseDto {
  return {
    id: 10,
    name: 'Vue Moderno',
    slug: 'vue-moderno',
    description: 'Aprenda Vue 3 com TypeScript.',
    thumbnailUrl: '/assets/vue-cover.png',
    categoryIds: [1],
    createdAt: '2026-01-01T00:00:00-03:00',
    updatedAt: '2026-01-01T00:00:00-03:00',
    ...overrides,
  };
}

function makeModule(overrides: Partial<ModuleDto> = {}): ModuleDto {
  return {
    id: 101,
    courseId: 10,
    title: 'Fundamentos',
    order: 0,
    createdAt: '2026-01-01T00:00:00-03:00',
    updatedAt: '2026-01-01T00:00:00-03:00',
    ...overrides,
  };
}

function makeCourseDetails(overrides: Partial<CourseDetailsDto> = {}): CourseDetailsDto {
  return {
    ...makeCourse(),
    categories: [{ id: 1, name: 'Front-end' }],
    modules: [
      {
        id: 101,
        title: 'Fundamentos',
        order: 0,
        lessons: [
          {
            id: 201,
            title: 'Introdução ao Vue',
            slug: 'introducao-ao-vue',
            description: 'Primeiros passos.',
            difficulty: 'facil',
            videoStatus: 'ready',
            videoDuration: 180,
            readingDuration: 5,
            isFree: true,
            published: true,
            order: 0,
          },
          {
            id: 202,
            title: 'Reatividade na Prática',
            slug: 'reatividade-na-pratica',
            description: 'Ref e reactive.',
            difficulty: 'intermediario',
            videoStatus: 'ready',
            videoDuration: 240,
            readingDuration: 7,
            isFree: false,
            published: false,
            order: 1,
          },
        ],
      },
      {
        id: 102,
        title: 'Componentes',
        order: 1,
        lessons: [],
      },
    ],
    ...overrides,
  };
}

function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/admin/cursos', component: AdminCoursesPage },
      { path: '/admin/cursos/novo', component: AdminCourseCreatePage },
      { path: '/admin/cursos/:courseId', component: AdminCourseEditPage },
      { path: '/admin/modulos/:moduleId/aulas/nova', component: { template: '<div />' } },
      { path: '/admin/aulas/:lessonSlug', component: { template: '<div />' } },
      { path: '/cursos', component: { template: '<div />' } },
      { path: '/planos', component: { template: '<div />' } },
      { path: '/perfil/conta', component: { template: '<div />' } },
      { path: '/entrar', component: { template: '<div />' } },
    ],
  });
}

function requestPath(input: RequestInfo | URL): string {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  return new URL(raw).pathname;
}

function parseRequestBody(body: BodyInit | null | undefined): unknown {
  if (typeof body !== 'string') {
    throw new Error('Expected JSON request body');
  }
  return JSON.parse(body) as unknown;
}

describe('Admin Courses & Modules pages', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    useAuthSession().clearSession();
    useAuthSession().setSessionUser(makeAdminUser());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    useAuthSession().clearSession();
  });

  describe('AdminCoursesPage', () => {
    it('lists courses from GET /courses and navigates to create and edit routes', async () => {
      fetchMock.mockImplementation((input, init) => {
        const path = requestPath(input);
        const method = init?.method ?? 'GET';
        if (path === '/courses' && method === 'GET') {
          return Promise.resolve(
            makeJsonResponse({
              courses: [
                makeCourse(),
                makeCourse({ id: 11, name: 'Node API', slug: 'node-api', categoryIds: [2] }),
              ],
            }),
          );
        }
        if (path === '/categories' && method === 'GET') {
          return Promise.resolve(
            makeJsonResponse({
              categories: [
                makeCategory({ id: 1, name: 'Front-end' }),
                makeCategory({ id: 2, name: 'Back-end' }),
              ],
            }),
          );
        }
        return Promise.resolve(makeJsonResponse({}, 404));
      });

      const router = createTestRouter();
      await router.push('/admin/cursos');
      await router.isReady();

      const wrapper = mount(AdminCoursesPage, {
        global: { plugins: [router] },
      });
      await flushPromises();

      const cards = wrapper.findAllComponents(CourseCard);
      expect(cards).toHaveLength(2);
      expect(cards[0]?.props('categories')).toEqual(['Front-end']);
      expect(cards[0]?.props('ctaLabel')).toBe('editar curso');
      expect(cards[1]?.props('categories')).toEqual(['Back-end']);

      await cards[0]?.get('button.c-button').trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.fullPath).toBe('/admin/cursos/vue-moderno');

      await router.push('/admin/cursos');
      await flushPromises();

      const addButton = wrapper
        .findAllComponents(BaseButton)
        .find((button) => button.text().includes('adicionar curso'));
      expect(addButton).toBeDefined();
      await addButton?.trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.fullPath).toBe('/admin/cursos/novo');
    });

    it('renders empty state when GET /courses returns an empty list', async () => {
      fetchMock.mockImplementation((input) => {
        const path = requestPath(input);
        if (path === '/courses') {
          return Promise.resolve(makeJsonResponse({ courses: [] }));
        }
        if (path === '/categories') {
          return Promise.resolve(makeJsonResponse({ categories: [] }));
        }
        return Promise.resolve(makeJsonResponse({}, 404));
      });

      const router = createTestRouter();
      await router.push('/admin/cursos');
      await router.isReady();

      const wrapper = mount(AdminCoursesPage, {
        global: { plugins: [router] },
      });
      await flushPromises();

      expect(wrapper.text()).toContain('Nenhum curso cadastrado.');
    });
  });

  describe('AdminCourseCreatePage', () => {
    it('uploads thumbnail via POST /uploads/image, submits POST /courses, and supports voltar tertiary button', async () => {
      const createdCourse = makeCourse({
        id: 25,
        name: 'TypeScript Avançado',
        slug: 'typescript-avancado',
        description: 'Tipagem estrita.',
        thumbnailUrl: '/assets/ts-cover.png',
        categoryIds: [1],
      });

      fetchMock.mockImplementation((input, init) => {
        const path = requestPath(input);
        const method = init?.method ?? 'GET';
        if (path === '/categories' && method === 'GET') {
          return Promise.resolve(makeJsonResponse({ categories: [makeCategory()] }));
        }
        if (path === '/uploads/image' && method === 'POST') {
          return Promise.resolve(
            makeJsonResponse({ url: '/assets/ts-cover.png', fileName: 'ts-cover.png' }, 201),
          );
        }
        if (path === '/courses' && method === 'POST') {
          return Promise.resolve(makeJsonResponse(createdCourse, 201));
        }
        return Promise.resolve(makeJsonResponse({}, 404));
      });

      const router = createTestRouter();
      await router.push('/admin/cursos/novo');
      await router.isReady();

      const wrapper = mount(AdminCourseCreatePage, {
        global: { plugins: [router] },
      });
      await flushPromises();

      const backButton = wrapper
        .findAllComponents(BaseButton)
        .find((button) => button.props('label') === 'voltar');
      expect(backButton?.props('variant')).toBe('tertiary');

      const dropzone = wrapper.getComponent(AvatarDropzone);
      const coverFile = new File([new Uint8Array([1, 2, 3])], 'cover.png', { type: 'image/png' });
      dropzone.vm.$emit('fileSelected', coverFile);
      dropzone.vm.$emit('dataUrlReady', 'data:image/png;base64,cover');
      await flushPromises();

      const uploadCall = fetchMock.mock.calls.find(
        ([url, init]) => requestPath(url) === '/uploads/image' && init?.method === 'POST',
      );
      expect(uploadCall).toBeDefined();
      expect(uploadCall?.[1]?.body).toBeInstanceOf(FormData);

      const inputs = wrapper.findAllComponents(BaseInput);
      const textarea = wrapper.getComponent(BaseTextarea);
      await inputs[0]?.get('input.c-input__control').setValue('TypeScript Avançado');
      await textarea.get('textarea.c-textarea__control').setValue('Tipagem estrita.');

      const categoryChip = wrapper.getComponent(TagChip);
      await categoryChip.trigger('click');

      await wrapper.get('form.p-admin-course-create__form').trigger('submit.prevent');
      await flushPromises();

      const postCourseCall = fetchMock.mock.calls.find(
        ([url, init]) => requestPath(url) === '/courses' && init?.method === 'POST',
      );
      expect(postCourseCall).toBeDefined();
      expect(parseRequestBody(postCourseCall?.[1]?.body)).toEqual({
        name: 'TypeScript Avançado',
        description: 'Tipagem estrita.',
        slug: 'typescript-avancado',
        thumbnail_url: '/assets/ts-cover.png',
        category_ids: [1],
      });
      expect(router.currentRoute.value.fullPath).toBe('/admin/cursos/typescript-avancado');
    });

    it('navigates back to /admin/cursos when clicking voltar', async () => {
      fetchMock.mockImplementation((input) => {
        if (requestPath(input) === '/categories') {
          return Promise.resolve(makeJsonResponse({ categories: [] }));
        }
        return Promise.resolve(makeJsonResponse({}, 404));
      });

      const router = createTestRouter();
      await router.push('/admin/cursos/novo');
      await router.isReady();

      const wrapper = mount(AdminCourseCreatePage, {
        global: { plugins: [router] },
      });
      await flushPromises();

      const backButton = wrapper
        .findAllComponents(BaseButton)
        .find((button) => button.props('label') === 'voltar');
      await backButton?.trigger('click');
      await flushPromises();

      expect(router.currentRoute.value.fullPath).toBe('/admin/cursos');
    });
  });

  describe('AdminCourseEditPage', () => {
    function setupEditMocks(courseDetails = makeCourseDetails()) {
      fetchMock.mockImplementation((input, init) => {
        const path = requestPath(input);
        const method = init?.method ?? 'GET';

        if (path === '/courses' && method === 'GET') {
          return Promise.resolve(makeJsonResponse({ courses: [makeCourse()] }));
        }
        if (path === '/categories' && method === 'GET') {
          return Promise.resolve(
            makeJsonResponse({
              categories: [
                makeCategory({ id: 1, name: 'Front-end' }),
                makeCategory({ id: 2, name: 'Arquitetura' }),
              ],
            }),
          );
        }
        if (path === '/courses/vue-moderno' && method === 'GET') {
          return Promise.resolve(makeJsonResponse(courseDetails));
        }
        if (path === '/courses/vue-moderno/modules' && method === 'GET') {
          return Promise.resolve(
            makeJsonResponse({
              modules: [
                makeModule({ id: 101, title: 'Fundamentos', order: 0 }),
                makeModule({ id: 102, title: 'Componentes', order: 1 }),
              ],
            }),
          );
        }
        if (path === '/courses/10' && method === 'PATCH') {
          const payload = parseRequestBody(init?.body) as Record<string, unknown>;
          return Promise.resolve(
            makeJsonResponse(
              makeCourse({
                name: (payload['name'] as string | undefined) ?? 'Vue Moderno',
                description:
                  (payload['description'] as string | undefined) ??
                  'Aprenda Vue 3 com TypeScript.',
                slug: (payload['slug'] as string | undefined) ?? 'vue-moderno',
                categoryIds: (payload['category_ids'] as number[] | undefined) ?? [1],
              }),
            ),
          );
        }
        if (path === '/courses/10/lessons/publish' && method === 'PATCH') {
          const payload = parseRequestBody(init?.body) as { published: boolean };
          return Promise.resolve(
            makeJsonResponse({
              courseId: 10,
              published: payload.published,
              updatedCount: 2,
            }),
          );
        }
        if (path === '/categories' && method === 'POST') {
          const payload = parseRequestBody(init?.body) as { name: string };
          return Promise.resolve(
            makeJsonResponse(makeCategory({ id: 3, name: payload.name }), 201),
          );
        }
        if (path === '/categories/2' && method === 'PATCH') {
          const payload = parseRequestBody(init?.body) as { name: string };
          return Promise.resolve(
            makeJsonResponse(makeCategory({ id: 2, name: payload.name })),
          );
        }
        if (path === '/categories/2' && method === 'DELETE') {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        if (path === '/courses/10' && method === 'DELETE') {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        if (path === '/modules/102' && method === 'DELETE') {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        if (path === '/courses/10/modules' && method === 'POST') {
          const payload = parseRequestBody(init?.body) as { title: string };
          return Promise.resolve(
            makeJsonResponse(
              makeModule({ id: 103, title: payload.title, order: 2 }),
              201,
            ),
          );
        }
        if (path === '/courses/10/modules/reorder' && method === 'PATCH') {
          const payload = parseRequestBody(init?.body) as { module_ids: number[] };
          const reordered = payload.module_ids.map((id, index) =>
            makeModule({
              id,
              title: id === 101 ? 'Fundamentos' : id === 102 ? 'Componentes' : 'Testes',
              order: index,
            }),
          );
          return Promise.resolve(makeJsonResponse({ modules: reordered }));
        }
        if (path === '/modules/101' && method === 'PATCH') {
          const payload = parseRequestBody(init?.body) as { title: string };
          return Promise.resolve(
            makeJsonResponse(makeModule({ id: 101, title: payload.title, order: 0 })),
          );
        }
        if (path === '/modules/101/lessons/reorder' && method === 'PATCH') {
          const payload = parseRequestBody(init?.body) as { lesson_ids: number[] };
          const lessonsMap = new Map(
            courseDetails.modules[0]?.lessons.map((lesson) => [lesson.id, lesson] as const) ?? [],
          );
          const reorderedLessons = payload.lesson_ids.map((id, index) => {
            const existing = lessonsMap.get(id);
            return {
              id,
              moduleId: 101,
              title: existing?.title ?? 'Aula',
              slug: existing?.slug ?? `aula-${id}`,
              description: existing?.description ?? '',
              difficulty: existing?.difficulty ?? 'facil',
              videoStatus: existing?.videoStatus ?? null,
              videoDuration: existing?.videoDuration ?? null,
              contentBlocks: [],
              readingDuration: existing?.readingDuration ?? 5,
              isFree: existing?.isFree ?? false,
              published: existing?.published ?? true,
              order: index,
              createdAt: '2026-01-01T00:00:00-03:00',
              updatedAt: '2026-01-01T00:00:00-03:00',
            };
          });
          return Promise.resolve(
            makeJsonResponse({
              moduleId: 101,
              lessons: reorderedLessons,
            }),
          );
        }
        return Promise.resolve(makeJsonResponse({}, 404));
      });
    }

    it('resolves numeric courseId param, updates general info, publishes lessons, and updates categories', async () => {
      setupEditMocks();

      const router = createTestRouter();
      await router.push('/admin/cursos/10');
      await router.isReady();

      const wrapper = mount(AdminCourseEditPage, {
        global: { plugins: [router] },
      });
      await flushPromises();

      expect(wrapper.text()).toContain('Vue Moderno');
      const subTabs = wrapper.getComponent(CourseSubTabs);
      expect(subTabs.props('modelValue')).toBe('general');

      const generalInputs = wrapper.findAllComponents(BaseInput);
      await generalInputs[0]?.get('input.c-input__control').setValue('Vue 3 Completo');
      await wrapper.get('form.p-admin-course-edit__form').trigger('submit.prevent');
      await flushPromises();

      const patchGeneralCall = fetchMock.mock.calls.find(
        ([url, init]) => requestPath(url) === '/courses/10' && init?.method === 'PATCH',
      );
      expect(patchGeneralCall).toBeDefined();
      expect(parseRequestBody(patchGeneralCall?.[1]?.body)).toEqual({
        name: 'Vue 3 Completo',
        description: 'Aprenda Vue 3 com TypeScript.',
        slug: 'vue-moderno',
        thumbnail_url: '/assets/vue-cover.png',
      });

      const publishButton = wrapper
        .findAllComponents(BaseButton)
        .find((button) => button.props('label') === 'publicar todas as aulas');
      expect(publishButton).toBeDefined();
      await publishButton?.trigger('click');
      await flushPromises();

      const publishCall = fetchMock.mock.calls.find(
        ([url, init]) =>
          requestPath(url) === '/courses/10/lessons/publish' && init?.method === 'PATCH',
      );
      expect(publishCall).toBeDefined();
      expect(parseRequestBody(publishCall?.[1]?.body)).toEqual({ published: true });

      const tabs = subTabs.findAll('button[role="tab"]');
      await tabs[1]?.trigger('click');
      await nextTick();
      expect(subTabs.props('modelValue')).toBe('categories');

      const chips = wrapper.findAllComponents(TagChip);
      expect(chips).toHaveLength(2);
      await chips[1]?.trigger('click');

      const saveCategoriesButton = wrapper
        .findAllComponents(BaseButton)
        .find((button) => button.props('label') === 'salvar');
      await saveCategoriesButton?.trigger('click');
      await flushPromises();

      const patchCategoriesCalls = fetchMock.mock.calls.filter(
        ([url, init]) => requestPath(url) === '/courses/10' && init?.method === 'PATCH',
      );
      expect(patchCategoriesCalls).toHaveLength(2);
      expect(parseRequestBody(patchCategoriesCalls[1]?.[1]?.body)).toEqual({
        category_ids: [1, 2],
      });
    });

    it('creates and reorders modules, edits module detail, reorders lessons, and navigates to lesson routes', async () => {
      setupEditMocks();

      const router = createTestRouter();
      await router.push('/admin/cursos/vue-moderno');
      await router.isReady();

      const wrapper = mount(AdminCourseEditPage, {
        global: { plugins: [router] },
      });
      await flushPromises();

      const subTabs = wrapper.getComponent(CourseSubTabs);
      const tabs = subTabs.findAll('button[role="tab"]');
      await tabs[2]?.trigger('click');
      await nextTick();

      const newModuleInput = wrapper
        .findAllComponents(BaseInput)
        .find((input) => input.props('label') === 'novo módulo');
      await newModuleInput?.get('input.c-input__control').setValue('Testes');
      await wrapper.get('form.p-admin-course-edit__inline-form').trigger('submit.prevent');
      await flushPromises();

      const postModuleCall = fetchMock.mock.calls.find(
        ([url, init]) => requestPath(url) === '/courses/10/modules' && init?.method === 'POST',
      );
      expect(postModuleCall).toBeDefined();
      expect(parseRequestBody(postModuleCall?.[1]?.body)).toEqual({ title: 'Testes' });

      const moduleCards = wrapper.findAll('.p-admin-course-edit__module-card');
      expect(moduleCards).toHaveLength(3);

      await moduleCards[1]?.trigger('dragstart');
      await moduleCards[0]?.trigger('drop');
      await flushPromises();

      const reorderModulesCall = fetchMock.mock.calls.find(
        ([url, init]) =>
          requestPath(url) === '/courses/10/modules/reorder' && init?.method === 'PATCH',
      );
      expect(reorderModulesCall).toBeDefined();
      expect(parseRequestBody(reorderModulesCall?.[1]?.body)).toEqual({
        module_ids: [102, 101, 103],
      });

      const editModuleButton = wrapper.get('button[aria-label="Editar módulo Fundamentos"]');
      await editModuleButton.trigger('click');
      await nextTick();

      expect(wrapper.find('.p-admin-course-edit__module-split').exists()).toBe(true);

      const moduleNameInput = wrapper
        .findAllComponents(BaseInput)
        .find((input) => input.props('label') === 'nome');
      await moduleNameInput?.get('input.c-input__control').setValue('Fundamentos Vue');
      await wrapper.get('form.p-admin-course-edit__module-info-col').trigger('submit.prevent');
      await flushPromises();

      const patchModuleCall = fetchMock.mock.calls.find(
        ([url, init]) => requestPath(url) === '/modules/101' && init?.method === 'PATCH',
      );
      expect(patchModuleCall).toBeDefined();
      expect(parseRequestBody(patchModuleCall?.[1]?.body)).toEqual({ title: 'Fundamentos Vue' });

      const lessonRows = wrapper.findAll('.p-admin-course-edit__lesson-row');
      expect(lessonRows).toHaveLength(2);
      await lessonRows[1]?.trigger('dragstart');
      await lessonRows[0]?.trigger('drop');
      await flushPromises();

      const reorderLessonsCall = fetchMock.mock.calls.find(
        ([url, init]) =>
          requestPath(url) === '/modules/101/lessons/reorder' && init?.method === 'PATCH',
      );
      expect(reorderLessonsCall).toBeDefined();
      expect(parseRequestBody(reorderLessonsCall?.[1]?.body)).toEqual({
        lesson_ids: [202, 201],
      });

      const editLessonButton = wrapper.get('button[aria-label="Editar aula Introdução ao Vue"]');
      await editLessonButton.trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.fullPath).toBe('/admin/aulas/introducao-ao-vue');

      const addLessonButton = wrapper
        .findAllComponents(BaseButton)
        .find((button) => button.props('label') === 'adicionar');
      await addLessonButton?.trigger('click');
      await flushPromises();
      expect(router.currentRoute.value.fullPath).toBe('/admin/modulos/101/aulas/nova');

      const backToModulesButton = wrapper
        .findAllComponents(BaseButton)
        .find((button) => button.props('label') === 'voltar');
      expect(backToModulesButton?.props('variant')).toBe('tertiary');
      await backToModulesButton?.trigger('click');
      await nextTick();
      expect(wrapper.find('.p-admin-course-edit__module-split').exists()).toBe(false);

      await wrapper.get('button[aria-label="Excluir módulo Componentes"]').trigger('click');
      await flushPromises();
      const deleteModuleCall = fetchMock.mock.calls.find(
        ([url, init]) => requestPath(url) === '/modules/102' && init?.method === 'DELETE',
      );
      expect(deleteModuleCall).toBeDefined();
    });

    it('manages categories inline and deletes a course after confirmation', async () => {
      setupEditMocks();

      const router = createTestRouter();
      await router.push('/admin/cursos/vue-moderno');
      await router.isReady();

      const wrapper = mount(AdminCourseEditPage, {
        global: { plugins: [router] },
      });
      await flushPromises();

      await wrapper.getComponent(CourseSubTabs).findAll('button[role="tab"]')[1]?.trigger('click');
      await nextTick();

      const newCategoryInput = wrapper
        .findAllComponents(BaseInput)
        .find((input) => input.props('label') === 'nova categoria');
      await newCategoryInput?.get('input.c-input__control').setValue('DevOps');
      await wrapper.get('form.p-admin-course-edit__inline-form').trigger('submit.prevent');
      await flushPromises();
      expect(wrapper.text()).toContain('DevOps');

      await wrapper.get('button[aria-label="Editar categoria Arquitetura"]').trigger('click');
      await nextTick();
      const renameInput = wrapper
        .findAllComponents(BaseInput)
        .find((input) => input.props('placeholder') === 'Nome da categoria' && !input.props('label'));
      await renameInput?.get('input.c-input__control').setValue('Sistemas');
      await wrapper.get('button[aria-label="Salvar categoria"]').trigger('click');
      await flushPromises();
      expect(wrapper.text()).toContain('Sistemas');

      await wrapper.get('button[aria-label="Excluir categoria Sistemas"]').trigger('click');
      await flushPromises();
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) => requestPath(url) === '/categories/2' && init?.method === 'DELETE',
        ),
      ).toBe(true);

      await wrapper.getComponent(CourseSubTabs).findAll('button[role="tab"]')[0]?.trigger('click');
      await nextTick();

      const deleteButton = wrapper
        .findAllComponents(BaseButton)
        .find((button) => button.props('label') === 'deletar curso');
      await deleteButton?.trigger('click');
      await nextTick();

      const confirmButton = wrapper
        .findAllComponents(BaseButton)
        .find((button) => button.props('label') === 'confirmar exclusão');
      await confirmButton?.trigger('click');
      await flushPromises();

      expect(
        fetchMock.mock.calls.some(
          ([url, init]) => requestPath(url) === '/courses/10' && init?.method === 'DELETE',
        ),
      ).toBe(true);
      expect(router.currentRoute.value.fullPath).toBe('/admin/cursos');
    });
  });
});
