import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApiUrl, requestJson } from '@/composables/api/api-client';
import { useAuthSession } from '@/composables/api/useAuthSession';
import {
  isApiClientError,
  type CoursesListDto,
  type ListCoursesQuery,
  type UserWithActivePlanDto,
} from '@/types/api';

const makeJsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const toRequestUrl = (input: RequestInfo | URL | undefined): string => {
  if (input === undefined) {
    return '';
  }
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  return input.url;
};

const makeSampleUser = (role: 'student' | 'admin' = 'student'): UserWithActivePlanDto => ({
  id: 1,
  email: 'aluno@example.com',
  username: 'aluno',
  profile_picture: null,
  preferences: { theme: 'dark' },
  role,
  active: true,
  created_at: '2026-01-01T00:00:00-03:00',
  updated_at: '2026-01-01T00:00:00-03:00',
  active_plan: null,
});

describe('api-client and useAuthSession', () => {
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

  it('builds API URLs and serializes query params cleanly', () => {
    expect(buildApiUrl('/lessons/intro-vue/stream/master.m3u8')).toBe(
      'http://localhost:3000/lessons/intro-vue/stream/master.m3u8',
    );

    const query: ListCoursesQuery = {
      category_id: 3,
      search: 'typescript',
    };
    expect(buildApiUrl('courses', query)).toBe(
      'http://localhost:3000/courses?category_id=3&search=typescript',
    );
  });

  it('sends credentials include, JSON body, and query params', async () => {
    const payload: CoursesListDto = { courses: [] };
    fetchMock.mockResolvedValueOnce(makeJsonResponse(payload, 200));

    const result = await requestJson<CoursesListDto>('/courses', {
      method: 'POST',
      query: { page: 1, active: true, skipped: undefined, nullable: null },
      body: { name: 'Curso TS' },
    });

    expect(result).toEqual(payload);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('http://localhost:3000/courses?page=1&active=true');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('include');
    expect(init?.body).toBe(JSON.stringify({ name: 'Curso TS' }));
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  });

  it('omits Content-Type header when sending FormData and handles 204 responses', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const formData = new FormData();
    formData.append('file', new Blob(['video'], { type: 'video/mp4' }), 'lesson.mp4');

    const result = await requestJson<undefined>('/lessons/10/video', {
      method: 'POST',
      body: formData,
    });

    expect(result).toBeUndefined();
    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(init?.credentials).toBe('include');
    expect(init?.body).toBe(formData);
    expect(new Headers(init?.headers).has('Content-Type')).toBe(false);
  });

  it('normalizes backend ApiErrorPayload into ApiClientError', async () => {
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid payload',
            details: [{ path: 'email', code: 'invalid_email', message: 'Invalid email' }],
          },
        },
        400,
      ),
    );

    let caught: unknown;
    try {
      await requestJson('/auth/register', { method: 'POST', body: { email: 'bad' } });
    } catch (error: unknown) {
      caught = error;
    }

    expect(isApiClientError(caught)).toBe(true);
    if (isApiClientError(caught)) {
      expect(caught.status).toBe(400);
      expect(caught.code).toBe('VALIDATION_ERROR');
      expect(caught.message).toBe('Invalid payload');
      expect(caught.details).toEqual([
        { path: 'email', code: 'invalid_email', message: 'Invalid email' },
      ]);
    }
  });

  it('shares one single-flight POST /auth/refresh across concurrent 401 calls and retries once', async () => {
    let resolveRefresh: ((res: Response) => void) | undefined;
    const refreshDeferred = new Promise<Response>((resolve) => {
      resolveRefresh = resolve;
    });

    let coursesAttempts = 0;
    let progressAttempts = 0;

    fetchMock.mockImplementation((input) => {
      const url = toRequestUrl(input);

      if (url.endsWith('/courses')) {
        coursesAttempts += 1;
        if (coursesAttempts === 1) {
          return Promise.resolve(
            makeJsonResponse(
              { error: { code: 'UNAUTHORIZED', message: 'Token expired' } },
              401,
            ),
          );
        }
        return Promise.resolve(makeJsonResponse({ courses: [] }, 200));
      }

      if (url.endsWith('/courses/1/progress')) {
        progressAttempts += 1;
        if (progressAttempts === 1) {
          return Promise.resolve(
            makeJsonResponse(
              { error: { code: 'UNAUTHORIZED', message: 'Token expired' } },
              401,
            ),
          );
        }
        return Promise.resolve(
          makeJsonResponse(
            {
              courseId: 1,
              totalPublishedLessons: 2,
              completedLessons: 1,
              completionPercentage: 50,
              lessons: [],
            },
            200,
          ),
        );
      }

      if (url.endsWith('/auth/refresh')) {
        return refreshDeferred;
      }

      return Promise.reject(new Error(`Unexpected URL: ${url}`));
    });

    const p1 = requestJson<CoursesListDto>('/courses');
    const p2 = requestJson<{ courseId: number }>('/courses/1/progress');

    await vi.waitFor(() => {
      const refreshCalls = fetchMock.mock.calls.filter(([u]) =>
        toRequestUrl(u).endsWith('/auth/refresh'),
      );
      expect(refreshCalls).toHaveLength(1);
    });

    resolveRefresh?.(
      makeJsonResponse(
        {
          user: makeSampleUser(),
          access_token: 'new-access',
          refresh_token: 'new-refresh',
        },
        200,
      ),
    );

    const [coursesRes, progressRes] = await Promise.all([p1, p2]);
    expect(coursesRes).toEqual({ courses: [] });
    expect(progressRes.courseId).toBe(1);

    const refreshCalls = fetchMock.mock.calls.filter(([u]) =>
      toRequestUrl(u).endsWith('/auth/refresh'),
    );
    expect(refreshCalls).toHaveLength(1);
    expect(refreshCalls[0]?.[1]?.method).toBe('POST');
    expect(refreshCalls[0]?.[1]?.credentials).toBe('include');
    expect(coursesAttempts).toBe(2);
    expect(progressAttempts).toBe(2);
  });

  it('does not call /auth/refresh for /auth/login, /auth/register, or /auth/refresh 401s', async () => {
    for (const authPath of ['/auth/login', '/auth/register', '/auth/refresh']) {
      fetchMock.mockResolvedValueOnce(
        makeJsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Invalid credentials' } }, 401),
      );

      await expect(requestJson(authPath, { method: 'POST', body: {} })).rejects.toMatchObject({
        status: 401,
        code: 'UNAUTHORIZED',
      });
    }

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('clears shared auth session and throws normalized error when refresh fails', async () => {
    const session = useAuthSession();
    session.setSessionUser(makeSampleUser('admin'));
    expect(session.isAuthenticated.value).toBe(true);
    expect(session.isAdmin.value).toBe(true);

    fetchMock
      .mockResolvedValueOnce(
        makeJsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }, 401),
      )
      .mockResolvedValueOnce(
        makeJsonResponse(
          { error: { code: 'UNAUTHORIZED', message: 'Refresh token revoked' } },
          401,
        ),
      );

    let caught: unknown;
    try {
      await requestJson('/users/me');
    } catch (error: unknown) {
      caught = error;
    }

    expect(isApiClientError(caught)).toBe(true);
    if (isApiClientError(caught)) {
      expect(caught.status).toBe(401);
      expect(caught.code).toBe('UNAUTHORIZED');
      expect(caught.message).toBe('Refresh token revoked');
    }
    expect(session.user.value).toBeNull();
    expect(session.isAuthenticated.value).toBe(false);
    expect(session.isAdmin.value).toBe(false);
  });

  it('bootstraps session via /users/me and handles 401 vs server error cleanly', async () => {
    const session = useAuthSession();
    const adminUser = makeSampleUser('admin');
    fetchMock.mockResolvedValueOnce(makeJsonResponse(adminUser, 200));

    const [firstBoot, secondBoot] = await Promise.all([
      session.bootstrapSession(),
      session.bootstrapSession(),
    ]);
    expect(firstBoot).toEqual(adminUser);
    expect(secondBoot).toEqual(adminUser);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(session.user.value).toEqual(adminUser);
    expect(session.isAdmin.value).toBe(true);
    expect(session.isBootstrapping.value).toBe(false);
    expect(session.sessionError.value).toBeNull();

    fetchMock
      .mockResolvedValueOnce(
        makeJsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Guest' } }, 401),
      )
      .mockResolvedValueOnce(
        makeJsonResponse({ error: { code: 'UNAUTHORIZED', message: 'No refresh token' } }, 401),
      );

    const guestBoot = await session.bootstrapSession();
    expect(guestBoot).toBeNull();
    expect(session.user.value).toBeNull();
    expect(session.isAuthenticated.value).toBe(false);
    expect(session.sessionError.value).toBeNull();

    fetchMock.mockResolvedValueOnce(
      makeJsonResponse({ error: { code: 'INTERNAL_ERROR', message: 'Database down' } }, 500),
    );

    const failedBoot = await session.bootstrapSession();
    expect(failedBoot).toBeNull();
    expect(session.user.value).toBeNull();
    expect(session.sessionError.value?.status).toBe(500);
    expect(session.sessionError.value?.code).toBe('INTERNAL_ERROR');
  });

  it('normalizes non-JSON HTTP errors and network failures', async () => {
    fetchMock.mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }));

    await expect(requestJson('/courses')).rejects.toMatchObject({
      status: 502,
      code: 'HTTP_502',
      message: 'Bad Gateway',
    });

    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await expect(requestJson('/courses')).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Failed to fetch',
    });
  });
});
