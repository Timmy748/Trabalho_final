import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import BaseButton from '@/components/atoms/BaseButton.vue';
import DifficultyBadge from '@/components/atoms/DifficultyBadge.vue';
import AdminShell from '@/components/molecules/AdminShell.vue';
import AvatarDropzone from '@/components/molecules/AvatarDropzone.vue';
import { useAuthSession } from '@/composables/api';
import AdminLessonEditorPage from '@/pages/AdminLessonEditorPage.vue';
import type { LessonWithCourseDto, PublicUserDto } from '@/types/api';

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeAdminUser(): PublicUserDto {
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
  };
}

function makeLesson(overrides: Partial<LessonWithCourseDto> = {}): LessonWithCourseDto {
  return {
    id: 42,
    moduleId: 5,
    courseId: 2,
    title: 'Aula 1',
    slug: 'aula-1',
    description: 'Descricao inicial da aula',
    difficulty: 'intermediate',
    videoStatus: null,
    videoDuration: null,
    contentBlocks: [
      {
        title: 'Bloco inicial A',
        body: 'Conteudo A',
        cite: 'Autor A',
        image: '/assets/a.png',
      },
      {
        title: 'Bloco inicial B',
        body: 'Conteudo B',
      },
    ],
    readingDuration: 10,
    isFree: true,
    published: false,
    order: 1,
    createdAt: '2026-01-01T00:00:00-03:00',
    updatedAt: '2026-01-01T00:00:00-03:00',
    ...overrides,
  };
}

function requestPath(input: RequestInfo | URL): string {
  const raw =
    typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  return new URL(raw).pathname;
}

function parseRequestBody(body: BodyInit | null | undefined): unknown {
  if (typeof body !== 'string') {
    throw new Error('Expected stringified JSON request body');
  }
  return JSON.parse(body) as unknown;
}

function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', redirect: '/admin/cursos' },
      { path: '/cursos', component: { template: '<div>Cursos</div>' } },
      { path: '/planos', component: { template: '<div>Planos</div>' } },
      { path: '/perfil/conta', component: { template: '<div>Conta</div>' } },
      { path: '/admin/cursos', component: { template: '<div>Admin Cursos</div>' } },
      { path: '/admin/planos', component: { template: '<div>Admin Planos</div>' } },
      { path: '/admin/alunos', component: { template: '<div>Admin Alunos</div>' } },
      { path: '/admin/modulos/:moduleId/aulas/nova', component: AdminLessonEditorPage },
      { path: '/admin/aulas/:lessonId', component: AdminLessonEditorPage },
    ],
  });
}

describe('AdminLessonEditorPage', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    useAuthSession().clearSession();
    useAuthSession().setSessionUser(makeAdminUser());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    useAuthSession().clearSession();
  });

  it('creates a lesson with dynamic content blocks, image upload, queued video upload, and tertiary back button', async () => {
    const createdLesson = makeLesson({
      id: 99,
      moduleId: 5,
      title: 'Vue Avancado',
      slug: 'vue-avancado',
      description: 'Aprenda composables',
      difficulty: 'advanced',
      readingDuration: 15,
      isFree: true,
      published: true,
      videoStatus: 'pending',
    });

    fetchMock.mockImplementation((input, init) => {
      const path = requestPath(input);
      const method = init?.method ?? 'GET';
      if (path === '/uploads/image' && method === 'POST') {
        return Promise.resolve(
          makeJsonResponse({ url: '/assets/block-img.png', fileName: 'block-img.png' }, 201),
        );
      }
      if (path === '/modules/5/lessons' && method === 'POST') {
        return Promise.resolve(makeJsonResponse(createdLesson, 201));
      }
      if (path === '/lessons/99/video' && method === 'POST') {
        return Promise.resolve(
          makeJsonResponse({ lessonId: 99, videoStatus: 'pending' }, 202),
        );
      }
      if (path === '/lessons/vue-avancado' && method === 'GET') {
        return Promise.resolve(makeJsonResponse(createdLesson, 200));
      }
      if (path === '/lessons/vue-avancado/video/status' && method === 'GET') {
        return Promise.resolve(
          makeJsonResponse({ lessonId: 99, videoStatus: 'pending', videoDuration: null }, 200),
        );
      }
      return Promise.resolve(makeJsonResponse({}, 404));
    });

    const router = createTestRouter();
    await router.push('/admin/modulos/5/aulas/nova');
    await router.isReady();

    const wrapper = mount(AdminLessonEditorPage, {
      global: { plugins: [router] },
    });
    await flushPromises();

    expect(wrapper.getComponent(AdminShell).props('activeTab')).toBe('courses');
    expect(wrapper.get('h1').text()).toBe('Adicionar aula');

    const backButton = wrapper
      .findAllComponents(BaseButton)
      .find((btn) => btn.props('label') === 'voltar');
    expect(backButton).toBeDefined();
    expect(backButton?.props('variant')).toBe('tertiary');

    await wrapper.get('#lesson-title').setValue('Vue Avançado');
    expect((wrapper.get('#lesson-slug').element as HTMLInputElement).value).toBe('vue-avancado');
    await wrapper.get('#lesson-description').setValue('Aprenda composables');

    await wrapper.get('button[data-difficulty="advanced"]').trigger('click');
    expect(wrapper.getComponent(DifficultyBadge).props('difficulty')).toBe('advanced');

    await wrapper.get('#lesson-reading-duration').setValue('15');
    await wrapper.get('[data-testid="toggle-is-free"]').trigger('click');
    await wrapper.get('[data-testid="toggle-published"]').trigger('click');

    const addBlockButton = wrapper.get('[data-testid="add-block-button"]');
    await addBlockButton.trigger('click');
    await addBlockButton.trigger('click');

    const blocks = wrapper.findAll('article.p-admin-lesson-editor__block-card');
    expect(blocks).toHaveLength(2);

    await blocks[0]?.get('input[id^="block-title-"]').setValue('Introducao');
    await blocks[0]?.get('textarea[id^="block-body-"]').setValue('Texto do bloco 1');
    await blocks[0]?.get('input[id^="block-cite-"]').setValue('Evan You');

    const firstDropzone = blocks[0]?.getComponent(AvatarDropzone);
    const blockImageFile = new File([new Uint8Array([1, 2, 3])], 'block.png', {
      type: 'image/png',
    });
    firstDropzone?.vm.$emit('fileSelected', blockImageFile);
    firstDropzone?.vm.$emit('dataUrlReady', 'data:image/png;base64,img');
    await flushPromises();

    await blocks[1]?.get('input[id^="block-title-"]').setValue('Resumo');
    await blocks[1]?.get('textarea[id^="block-body-"]').setValue('Texto do bloco 2');
    await blocks[1]?.get('input[id^="block-cite-"]').setValue('   ');

    const videoFile = new File([new Uint8Array([4, 5, 6])], 'aula.mp4', { type: 'video/mp4' });
    const videoInput = wrapper.get('[data-testid="video-file-input"]');
    Object.defineProperty(videoInput.element, 'files', {
      value: [videoFile],
      configurable: true,
    });
    await videoInput.trigger('change');
    await nextTick();
    expect(wrapper.text()).toContain('aula.mp4');

    await wrapper.get('form.p-admin-lesson-editor__form').trigger('submit.prevent');
    await flushPromises();

    const createCall = fetchMock.mock.calls.find(
      ([url, init]) => requestPath(url) === '/modules/5/lessons' && init?.method === 'POST',
    );
    expect(createCall).toBeDefined();
    expect(parseRequestBody(createCall?.[1]?.body)).toEqual({
      title: 'Vue Avançado',
      slug: 'vue-avancado',
      description: 'Aprenda composables',
      difficulty: 'advanced',
      content_blocks: [
        {
          title: 'Introducao',
          body: 'Texto do bloco 1',
          cite: 'Evan You',
          image: '/assets/block-img.png',
        },
        {
          title: 'Resumo',
          body: 'Texto do bloco 2',
        },
      ],
      reading_duration: 15,
      is_free: true,
      published: true,
    });

    const videoUploadCall = fetchMock.mock.calls.find(
      ([url, init]) => requestPath(url) === '/lessons/99/video' && init?.method === 'POST',
    );
    expect(videoUploadCall).toBeDefined();
    expect(videoUploadCall?.[1]?.body).toBeInstanceOf(FormData);
    expect(router.currentRoute.value.path).toBe('/admin/aulas/vue-avancado');

    wrapper.unmount();

    const routerBack = createTestRouter();
    await routerBack.push('/admin/modulos/5/aulas/nova');
    await routerBack.isReady();
    const backWrapper = mount(AdminLessonEditorPage, {
      global: { plugins: [routerBack] },
    });
    await flushPromises();
    await backWrapper.get('[data-testid="back-button"]').trigger('click');
    await flushPromises();
    expect(routerBack.currentRoute.value.path).toBe('/admin/cursos');
    backWrapper.unmount();
  });

  it('hydrates lesson in edit mode, reorders/edits blocks, patches lesson, uploads & polls HLS video, deletes video, and deletes lesson', async () => {
    vi.useFakeTimers();

    const initialLesson = makeLesson();
    let statusPollCount = 0;

    fetchMock.mockImplementation((input, init) => {
      const path = requestPath(input);
      const method = init?.method ?? 'GET';
      if (path === '/lessons/aula-1' && method === 'GET') {
        return Promise.resolve(makeJsonResponse(initialLesson, 200));
      }
      if (path === '/lessons/42' && method === 'PATCH') {
        const body = parseRequestBody(init?.body) as {
          title?: string;
          slug?: string;
          content_blocks?: LessonWithCourseDto['contentBlocks'];
        };
        return Promise.resolve(
          makeJsonResponse(
            makeLesson({
              title: body.title ?? initialLesson.title,
              slug: body.slug ?? initialLesson.slug,
              contentBlocks: body.content_blocks ?? [],
            }),
            200,
          ),
        );
      }
      if (path === '/lessons/42/video' && method === 'POST') {
        return Promise.resolve(makeJsonResponse({ lessonId: 42, videoStatus: 'pending' }, 202));
      }
      if (path === '/lessons/aula-1/video/status' && method === 'GET') {
        statusPollCount += 1;
        if (statusPollCount === 1) {
          return Promise.resolve(
            makeJsonResponse({ lessonId: 42, videoStatus: 'processing', videoDuration: null }, 200),
          );
        }
        return Promise.resolve(
          makeJsonResponse({ lessonId: 42, videoStatus: 'ready', videoDuration: 200 }, 200),
        );
      }
      if (path === '/lessons/42/video' && method === 'DELETE') {
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (path === '/lessons/42' && method === 'DELETE') {
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return Promise.resolve(makeJsonResponse({}, 404));
    });

    const router = createTestRouter();
    await router.push('/admin/aulas/aula-1');
    await router.isReady();

    const wrapper = mount(AdminLessonEditorPage, {
      global: { plugins: [router] },
    });
    await flushPromises();

    expect(wrapper.get('h1').text()).toBe('Editar aula');
    expect((wrapper.get('#lesson-title').element as HTMLInputElement).value).toBe('Aula 1');
    expect(wrapper.get('[data-testid="video-status-badge"]').text()).toBe('sem vídeo');

    expect(wrapper.findAll('article.p-admin-lesson-editor__block-card')).toHaveLength(2);

    await wrapper.get('[data-testid="move-block-down-0"]').trigger('click');
    await wrapper.get('[data-testid="remove-block-1"]').trigger('click');
    await wrapper.get('[data-testid="add-block-button"]').trigger('click');

    const editedBlocks = wrapper.findAll('article.p-admin-lesson-editor__block-card');
    expect(editedBlocks).toHaveLength(2);
    await editedBlocks[1]?.get('input[id^="block-title-"]').setValue('Bloco novo C');
    await editedBlocks[1]?.get('textarea[id^="block-body-"]').setValue('Conteudo C');

    await wrapper.get('#lesson-title').setValue('Aula 1 Editada');
    await wrapper.get('form.p-admin-lesson-editor__form').trigger('submit.prevent');
    await flushPromises();

    const patchCall = fetchMock.mock.calls.find(
      ([url, init]) => requestPath(url) === '/lessons/42' && init?.method === 'PATCH',
    );
    expect(patchCall).toBeDefined();
    expect(parseRequestBody(patchCall?.[1]?.body)).toEqual({
      title: 'Aula 1 Editada',
      slug: 'aula-1',
      description: 'Descricao inicial da aula',
      difficulty: 'intermediate',
      content_blocks: [
        {
          title: 'Bloco inicial B',
          body: 'Conteudo B',
        },
        {
          title: 'Bloco novo C',
          body: 'Conteudo C',
        },
      ],
      reading_duration: 10,
      is_free: true,
      published: false,
    });

    const videoFile = new File([new Uint8Array([9, 8, 7])], 'video.webm', { type: 'video/webm' });
    const videoInput = wrapper.get('[data-testid="video-file-input"]');
    Object.defineProperty(videoInput.element, 'files', {
      value: [videoFile],
      configurable: true,
    });
    await videoInput.trigger('change');
    await flushPromises();

    expect(wrapper.get('[data-testid="video-status-badge"]').text()).toBe('na fila');

    await vi.advanceTimersByTimeAsync(2500);
    await flushPromises();
    expect(wrapper.get('[data-testid="video-status-badge"]').text()).toBe('processando HLS');

    await vi.advanceTimersByTimeAsync(2500);
    await flushPromises();
    expect(wrapper.get('[data-testid="video-status-badge"]').text()).toContain(
      'pronto para reprodução · 03:20',
    );

    await vi.advanceTimersByTimeAsync(5000);
    await flushPromises();
    expect(statusPollCount).toBe(2);

    await wrapper.get('[data-testid="delete-video-button"]').trigger('click');
    await flushPromises();

    const deleteVideoCall = fetchMock.mock.calls.find(
      ([url, init]) => requestPath(url) === '/lessons/42/video' && init?.method === 'DELETE',
    );
    expect(deleteVideoCall).toBeDefined();
    expect(wrapper.get('[data-testid="video-status-badge"]').text()).toBe('sem vídeo');

    await wrapper.get('[data-testid="delete-lesson-button"]').trigger('click');
    await wrapper.get('[data-testid="confirm-delete-lesson-button"]').trigger('click');
    await flushPromises();

    const deleteLessonCall = fetchMock.mock.calls.find(
      ([url, init]) => requestPath(url) === '/lessons/42' && init?.method === 'DELETE',
    );
    expect(deleteLessonCall).toBeDefined();
    expect(router.currentRoute.value.path).toBe('/admin/cursos');

    wrapper.unmount();
  });

  it('clears video polling interval on unmount', async () => {
    vi.useFakeTimers();

    let pollCalls = 0;
    const processingLesson = makeLesson({ videoStatus: 'processing' });

    fetchMock.mockImplementation((input, init) => {
      const path = requestPath(input);
      const method = init?.method ?? 'GET';
      if (path === '/lessons/aula-1' && method === 'GET') {
        return Promise.resolve(makeJsonResponse(processingLesson, 200));
      }
      if (path === '/lessons/aula-1/video/status' && method === 'GET') {
        pollCalls += 1;
        return Promise.resolve(
          makeJsonResponse({ lessonId: 42, videoStatus: 'processing', videoDuration: null }, 200),
        );
      }
      return Promise.resolve(makeJsonResponse({}, 404));
    });

    const router = createTestRouter();
    await router.push('/admin/aulas/aula-1');
    await router.isReady();

    const wrapper = mount(AdminLessonEditorPage, {
      global: { plugins: [router] },
    });
    await flushPromises();

    await vi.advanceTimersByTimeAsync(2500);
    await flushPromises();
    expect(pollCalls).toBe(1);

    wrapper.unmount();

    await vi.advanceTimersByTimeAsync(7500);
    await flushPromises();
    expect(pollCalls).toBe(1);
  });
});
