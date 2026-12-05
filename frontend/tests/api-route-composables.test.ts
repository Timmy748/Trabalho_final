import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  resolveAssetUrl,
  useAuthSession,
  useDeleteLessonComplete,
  useDeleteUsersMe,
  useGetAuth,
  useGetCategories,
  useGetCourseBySlug,
  useGetCourseModules,
  useGetCourseProgress,
  useGetCourses,
  useGetLessonBySlug,
  useGetLessonStreamUrl,
  useGetPlans,
  useGetUsersMe,
  usePatchLessonProgress,
  usePatchUsersMe,
  usePostAuthLogin,
  usePostAuthLogout,
  usePostAuthRegister,
  usePostLessonComplete,
  usePostLessonVideo,
  usePostPlanSubscribe,
  usePostUploadImage,
} from '@/composables/api';
import {
  isApiClientError,
  type AuthResponseDto,
  type CategoriesListDto,
  type CourseDetailsDto,
  type CourseProgressDto,
  type CoursesListDto,
  type LessonWithCourseDto,
  type ModulesListDto,
  type PlanDto,
  type PublicUserDto,
  type UploadedImageDto,
  type UserLessonProgressDto,
  type UserPlanDto,
  type UserWithActivePlanDto,
} from '@/types/api';

const makeJsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const makePublicUser = (overrides: Partial<PublicUserDto> = {}): PublicUserDto => ({
  id: 7,
  email: 'student@example.com',
  username: 'student',
  profile_picture: null,
  preferences: { theme: 'dark' },
  role: 'student',
  active: true,
  created_at: '2026-01-01T00:00:00-03:00',
  updated_at: '2026-01-01T00:00:00-03:00',
  ...overrides,
});

const makeUserWithPlan = (
  overrides: Partial<UserWithActivePlanDto> = {},
): UserWithActivePlanDto => ({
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
});

describe('api route composables', () => {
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

  it('handles loading, success, error, and reset state transitions in auth composables', async () => {
    let resolveLogin: ((res: Response) => void) | undefined;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveLogin = resolve;
        }),
    );

    const login = usePostAuthLogin();
    expect(login.status.value).toBe('idle');
    expect(login.isLoading.value).toBe(false);
    expect(login.data.value).toBeNull();
    expect(login.error.value).toBeNull();

    const pendingLogin = login.execute({
      email: 'student@example.com',
      password: 'secret-password',
    });

    expect(login.status.value).toBe('loading');
    expect(login.isLoading.value).toBe(true);

    const authResponse: AuthResponseDto = {
      user: makePublicUser(),
      access_token: 'access-1',
      refresh_token: 'refresh-1',
    };
    resolveLogin?.(makeJsonResponse(authResponse, 200));

    const resolved = await pendingLogin;
    expect(resolved).toEqual(authResponse);
    expect(login.status.value).toBe('success');
    expect(login.isLoading.value).toBe(false);
    expect(login.data.value).toEqual(authResponse);
    expect(login.error.value).toBeNull();

    const session = useAuthSession();
    expect(session.isAuthenticated.value).toBe(true);
    expect(session.user.value?.email).toBe('student@example.com');

    const [loginUrl, loginInit] = fetchMock.mock.calls[0] ?? [];
    expect(loginUrl).toBe('http://localhost:3000/auth/login');
    expect(loginInit?.method).toBe('POST');
    expect(loginInit?.body).toBe(
      JSON.stringify({ email: 'student@example.com', password: 'secret-password' }),
    );

    login.reset();
    expect(login.status.value).toBe('idle');
    expect(login.data.value).toBeNull();
    expect(login.error.value).toBeNull();

    fetchMock.mockResolvedValueOnce(
      makeJsonResponse(
        { error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' } },
        401,
      ),
    );

    let caughtError: unknown;
    try {
      await login.execute({ email: 'student@example.com', password: 'wrong' });
    } catch (err: unknown) {
      caughtError = err;
    }

    expect(isApiClientError(caughtError)).toBe(true);
    expect(login.status.value).toBe('error');
    expect(login.isLoading.value).toBe(false);
    expect(login.error.value?.code).toBe('UNAUTHORIZED');
    expect(login.error.value?.status).toBe(401);
  });

  it('registers, logs out, and manages auth session state cleanly', async () => {
    const authResponse: AuthResponseDto = {
      user: makePublicUser({ id: 9, email: 'new@example.com', username: 'newuser' }),
      access_token: 'access-new',
      refresh_token: 'refresh-new',
    };
    fetchMock
      .mockResolvedValueOnce(makeJsonResponse(authResponse, 201))
      .mockResolvedValueOnce(makeJsonResponse({ ok: true }, 200));

    const register = usePostAuthRegister();
    const logout = usePostAuthLogout();
    const session = useAuthSession();

    await register.execute({
      email: 'new@example.com',
      username: 'newuser',
      password: 'password123',
    });

    expect(session.isAuthenticated.value).toBe(true);
    expect(session.user.value?.username).toBe('newuser');
    const [regUrl, regInit] = fetchMock.mock.calls[0] ?? [];
    expect(regUrl).toBe('http://localhost:3000/auth/register');
    expect(regInit?.method).toBe('POST');

    const logoutRes = await logout.execute();
    expect(logoutRes).toEqual({ ok: true });
    expect(session.isAuthenticated.value).toBe(false);
    expect(session.user.value).toBeNull();

    const [logoutUrl, logoutInit] = fetchMock.mock.calls[1] ?? [];
    expect(logoutUrl).toBe('http://localhost:3000/auth/logout');
    expect(logoutInit?.method).toBe('POST');
  });

  it('syncs and clears useAuthSession in users me composables', async () => {
    const userWithPlan = makeUserWithPlan();
    const updatedProfile = makePublicUser({ username: 'updated-student' });

    fetchMock
      .mockResolvedValueOnce(makeJsonResponse(userWithPlan, 200))
      .mockResolvedValueOnce(makeJsonResponse(updatedProfile, 200))
      .mockResolvedValueOnce(makeJsonResponse({ deleted: true }, 200));

    const getMe = useGetUsersMe();
    const getAuthAlias = useGetAuth();
    expect(typeof getAuthAlias.execute).toBe('function');

    const session = useAuthSession();
    const fetchedUser = await getMe.execute();
    expect(fetchedUser).toEqual(userWithPlan);
    expect(session.user.value).toEqual(userWithPlan);

    const patchMe = usePatchUsersMe();
    const patched = await patchMe.execute({ username: 'updated-student' });
    expect(patched).toEqual(updatedProfile);
    expect(session.user.value?.username).toBe('updated-student');
    expect(session.user.value?.active_plan).toEqual(userWithPlan.active_plan);

    const [patchUrl, patchInit] = fetchMock.mock.calls[1] ?? [];
    expect(patchUrl).toBe('http://localhost:3000/users/me');
    expect(patchInit?.method).toBe('PATCH');
    expect(patchInit?.body).toBe(JSON.stringify({ username: 'updated-student' }));

    const deleteMe = useDeleteUsersMe();
    const deleted = await deleteMe.execute();
    expect(deleted).toEqual({ deleted: true });
    expect(session.user.value).toBeNull();
    expect(session.isAuthenticated.value).toBe(false);

    const [deleteUrl, deleteInit] = fetchMock.mock.calls[2] ?? [];
    expect(deleteUrl).toBe('http://localhost:3000/users/me');
    expect(deleteInit?.method).toBe('DELETE');
  });

  it('executes plans, categories, courses, and modules composables with expected URLs and methods', async () => {
    const plans: readonly PlanDto[] = [
      {
        id: 1,
        name: 'Starter',
        value: 4900,
        createdAt: '2026-01-01T00:00:00-03:00',
        updatedAt: '2026-01-01T00:00:00-03:00',
      },
    ];
    const categories: CategoriesListDto = {
      categories: [
        {
          id: 2,
          name: 'Frontend',
          createdAt: '2026-01-01T00:00:00-03:00',
          updatedAt: '2026-01-01T00:00:00-03:00',
        },
      ],
    };
    const courses: CoursesListDto = {
      courses: [
        {
          id: 3,
          name: 'Vue 3 Masterclass',
          slug: 'vue-3-masterclass',
          description: 'Learn Vue 3',
          thumbnailUrl: null,
          categoryIds: [2],
          createdAt: '2026-01-01T00:00:00-03:00',
          updatedAt: '2026-01-01T00:00:00-03:00',
        },
      ],
    };
    const courseDetails: CourseDetailsDto = {
      id: 3,
      name: 'Vue 3 Masterclass',
      slug: 'vue-3-masterclass',
      description: 'Learn Vue 3',
      thumbnailUrl: null,
      categoryIds: [2],
      createdAt: '2026-01-01T00:00:00-03:00',
      updatedAt: '2026-01-01T00:00:00-03:00',
      categories: [{ id: 2, name: 'Frontend' }],
      modules: [],
    };
    const modulesList: ModulesListDto = {
      modules: [
        {
          id: 10,
          courseId: 3,
          title: 'Basics',
          order: 1,
          createdAt: '2026-01-01T00:00:00-03:00',
          updatedAt: '2026-01-01T00:00:00-03:00',
        },
      ],
    };

    fetchMock
      .mockResolvedValueOnce(makeJsonResponse(plans, 200))
      .mockResolvedValueOnce(makeJsonResponse(categories, 200))
      .mockResolvedValueOnce(makeJsonResponse(courses, 200))
      .mockResolvedValueOnce(makeJsonResponse(courseDetails, 200))
      .mockResolvedValueOnce(makeJsonResponse(modulesList, 200));

    const getPlans = useGetPlans();
    const getCategories = useGetCategories();
    const getCourses = useGetCourses();
    const getCourseBySlug = useGetCourseBySlug();
    const getCourseModules = useGetCourseModules();

    expect(await getPlans.execute()).toEqual(plans);
    expect(await getCategories.execute()).toEqual(categories);
    expect(await getCourses.execute({ category_id: 2, search: 'vue' })).toEqual(courses);
    expect(await getCourseBySlug.execute('vue-3-masterclass')).toEqual(courseDetails);
    expect(await getCourseModules.execute('vue-3-masterclass')).toEqual(modulesList);

    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://localhost:3000/plans');
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('GET');

    expect(fetchMock.mock.calls[1]?.[0]).toBe('http://localhost:3000/categories');
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('GET');

    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      'http://localhost:3000/courses?category_id=2&search=vue',
    );
    expect(fetchMock.mock.calls[2]?.[1]?.method).toBe('GET');

    expect(fetchMock.mock.calls[3]?.[0]).toBe('http://localhost:3000/courses/vue-3-masterclass');
    expect(fetchMock.mock.calls[3]?.[1]?.method).toBe('GET');

    expect(fetchMock.mock.calls[4]?.[0]).toBe(
      'http://localhost:3000/courses/vue-3-masterclass/modules',
    );
    expect(fetchMock.mock.calls[4]?.[1]?.method).toBe('GET');
  });

  it('executes lessons composables and builds lesson stream URLs', async () => {
    const lesson: LessonWithCourseDto = {
      id: 15,
      moduleId: 10,
      courseId: 3,
      title: 'Reactivity',
      slug: 'reactivity',
      description: 'ShallowRef and Ref',
      difficulty: 'beginner',
      videoStatus: 'ready',
      videoDuration: 180,
      contentBlocks: [{ title: 'Intro', body: 'Hello' }],
      readingDuration: 5,
      isFree: true,
      published: true,
      order: 1,
      createdAt: '2026-01-01T00:00:00-03:00',
      updatedAt: '2026-01-01T00:00:00-03:00',
    };

    fetchMock
      .mockResolvedValueOnce(makeJsonResponse(lesson, 200))
      .mockResolvedValueOnce(makeJsonResponse({ lessonId: 15, videoStatus: 'pending' }, 202));

    const getLessonBySlug = useGetLessonBySlug();
    expect(await getLessonBySlug.execute('reactivity')).toEqual(lesson);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://localhost:3000/lessons/reactivity');
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('GET');

    expect(useGetLessonStreamUrl('reactivity', 'master.m3u8')).toBe(
      'http://localhost:3000/lessons/reactivity/stream/master.m3u8',
    );
    expect(useGetLessonStreamUrl('reactivity')).toBe(
      'http://localhost:3000/lessons/reactivity/stream/master.m3u8',
    );

    const postVideo = usePostLessonVideo();
    const videoBlob = new Blob(['video-bytes'], { type: 'video/mp4' });
    const uploadResult = await postVideo.execute(15, videoBlob);
    expect(uploadResult).toEqual({ lessonId: 15, videoStatus: 'pending' });
    expect(fetchMock.mock.calls[1]?.[0]).toBe('http://localhost:3000/lessons/15/video');
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('POST');
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBeInstanceOf(FormData);
  });

  it('executes progress composables for course progress, watched seconds, complete, and uncomplete', async () => {
    const courseProgress: CourseProgressDto = {
      courseId: 3,
      totalPublishedLessons: 4,
      completedLessons: 1,
      completionPercentage: 25,
      lessons: [],
    };
    const progressPatch: UserLessonProgressDto = {
      id: 1,
      userId: 7,
      lessonId: 15,
      watchedSeconds: 120,
      completed: false,
      completedAt: null,
      updatedAt: '2026-01-01T00:00:00-03:00',
    };
    const progressCompleted: UserLessonProgressDto = {
      ...progressPatch,
      completed: true,
      completedAt: '2026-01-01T00:05:00-03:00',
    };
    const progressUncompleted: UserLessonProgressDto = {
      ...progressPatch,
      completed: false,
      completedAt: null,
    };

    fetchMock
      .mockResolvedValueOnce(makeJsonResponse(courseProgress, 200))
      .mockResolvedValueOnce(makeJsonResponse(progressPatch, 200))
      .mockResolvedValueOnce(makeJsonResponse(progressCompleted, 200))
      .mockResolvedValueOnce(makeJsonResponse(progressUncompleted, 200));

    const getCourseProgress = useGetCourseProgress();
    const patchLessonProgress = usePatchLessonProgress();
    const postLessonComplete = usePostLessonComplete();
    const deleteLessonComplete = useDeleteLessonComplete();

    expect(await getCourseProgress.execute('vue-3-masterclass')).toEqual(courseProgress);
    expect(await patchLessonProgress.execute(15, { watched_seconds: 120 })).toEqual(progressPatch);
    expect(await postLessonComplete.execute(15)).toEqual(progressCompleted);
    expect(await deleteLessonComplete.execute(15)).toEqual(progressUncompleted);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://localhost:3000/courses/vue-3-masterclass/progress',
    );
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('GET');

    expect(fetchMock.mock.calls[1]?.[0]).toBe('http://localhost:3000/lessons/15/progress');
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('PATCH');
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(JSON.stringify({ watched_seconds: 120 }));

    expect(fetchMock.mock.calls[2]?.[0]).toBe('http://localhost:3000/lessons/15/complete');
    expect(fetchMock.mock.calls[2]?.[1]?.method).toBe('POST');

    expect(fetchMock.mock.calls[3]?.[0]).toBe('http://localhost:3000/lessons/15/complete');
    expect(fetchMock.mock.calls[3]?.[1]?.method).toBe('DELETE');
  });

  it('subscribes to a plan via POST /plans/:id/subscribe and refreshes user session', async () => {
    const subscription: UserPlanDto = {
      id: 42,
      user_id: 7,
      plan_id: 3,
      plan_name: 'Vitalício',
      payment_value: 1997.99,
      created_at: '2026-01-01T00:00:00Z',
      expires_at: '2099-01-01T00:00:00Z',
    };
    const refreshedUser = makeUserWithPlan({
      active_plan: subscription,
    });

    fetchMock
      .mockResolvedValueOnce(makeJsonResponse(subscription, 200))
      .mockResolvedValueOnce(makeJsonResponse(refreshedUser, 200));

    const subscribe = usePostPlanSubscribe();
    const result = await subscribe.execute(3);

    expect(result).toEqual(subscription);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://localhost:3000/plans/3/subscribe');
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('http://localhost:3000/users/me');
    expect(useAuthSession().user.value?.active_plan).toEqual(subscription);
  });

  it('uploads an image with FormData via usePostUploadImage and resolves /assets/ URLs', async () => {
    const uploaded: UploadedImageDto = {
      url: '/assets/avatar-123.png',
      fileName: 'avatar-123.png',
    };
    fetchMock.mockResolvedValueOnce(makeJsonResponse(uploaded, 201));

    const upload = usePostUploadImage();
    const file = new Blob(['png-bytes'], { type: 'image/png' });
    const result = await upload.execute(file);

    expect(result).toEqual(uploaded);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://localhost:3000/uploads/image');
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBeInstanceOf(FormData);

    expect(resolveAssetUrl('/assets/avatar-123.png')).toBe(
      'http://localhost:3000/assets/avatar-123.png',
    );
    expect(resolveAssetUrl('https://cdn.example.com/img.png')).toBe(
      'https://cdn.example.com/img.png',
    );
    expect(resolveAssetUrl(null)).toBeNull();
    expect(resolveAssetUrl('   ')).toBeNull();
  });
});
