import {
  createApiClientError,
  isApiClientError,
  type ApiClientError,
  type ApiErrorPayload,
  type AuthResponseDto,
} from '@/types/api';

export type ApiRequestError = ApiClientError;

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export type QueryParamPrimitive = string | number | boolean;
export type QueryParamValue =
  | QueryParamPrimitive
  | readonly QueryParamPrimitive[]
  | null
  | undefined;
export type QueryParams = Readonly<Record<string, QueryParamValue>> | object;

export interface ApiRequestOptions {
  readonly method?: HttpMethod;
  readonly query?: QueryParams;
  readonly body?: unknown;
  readonly headers?: HeadersInit;
  readonly signal?: AbortSignal;
  readonly skipAuthRefresh?: boolean;
}

const DEFAULT_API_BASE_URL = 'http://localhost:3000';
const AUTH_REFRESH_EXCLUDED_PATHS = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
]);

let inFlightRefreshPromise: Promise<void> | null = null;
let sessionClearHandler: (() => void) | null = null;

export const setSessionClearHandler = (handler: (() => void) | null): void => {
  sessionClearHandler = handler;
};

export const getApiBaseUrl = (): string => {
  const configured = import.meta.env.VITE_API_BASE_URL;
  const raw =
    typeof configured === 'string' && configured.trim() !== ''
      ? configured.trim()
      : DEFAULT_API_BASE_URL;
  return raw.replace(/\/+$/, '');
};

const isQueryPrimitive = (value: unknown): value is QueryParamPrimitive =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';

export const serializeQueryParams = (query?: QueryParams): string => {
  if (query === undefined) {
    return '';
  }

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) {
      continue;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        if (isQueryPrimitive(item)) {
          params.append(key, String(item));
        }
      }
    } else if (isQueryPrimitive(value)) {
      params.set(key, String(value));
    }
  }

  const serialized = params.toString();
  return serialized === '' ? '' : `?${serialized}`;
};

export const buildApiUrl = (path: string, query?: QueryParams): string => {
  const queryString = serializeQueryParams(query);
  if (/^https?:\/\//i.test(path)) {
    if (queryString === '') {
      return path;
    }
    const separator = path.includes('?') ? '&' : '?';
    return `${path}${separator}${queryString.slice(1)}`;
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${getApiBaseUrl()}${normalizedPath}${queryString}`;
};

const extractNormalizedPathname = (path: string): string => {
  let pathname = path;
  if (/^https?:\/\//i.test(path)) {
    try {
      pathname = new URL(path).pathname;
    } catch {
      pathname = path;
    }
  } else {
    pathname = path.split('?')[0]?.split('#')[0] ?? path;
  }

  const withLeadingSlash = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return withLeadingSlash.length > 1 ? withLeadingSlash.replace(/\/+$/, '') : withLeadingSlash;
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

const isApiErrorPayload = (value: unknown): value is ApiErrorPayload => {
  if (!isRecord(value) || !isRecord(value.error)) {
    return false;
  }
  return typeof value.error.code === 'string' && typeof value.error.message === 'string';
};

const parseResponseBody = async (response: Response): Promise<unknown> => {
  if (response.status === 204) {
    return undefined;
  }

  if (typeof response.text === 'function') {
    const rawText = await response.text();
    if (rawText.trim() === '') {
      return undefined;
    }
    try {
      return JSON.parse(rawText) as unknown;
    } catch {
      return rawText;
    }
  }

  if (typeof response.json === 'function') {
    try {
      return (await response.json()) as unknown;
    } catch {
      return undefined;
    }
  }

  return undefined;
};

const normalizeHttpError = async (response: Response): Promise<ApiRequestError> => {
  const body = await parseResponseBody(response);
  if (isApiErrorPayload(body)) {
    return createApiClientError({
      status: response.status,
      code: body.error.code,
      message: body.error.message,
      ...(body.error.details !== undefined ? { details: body.error.details } : {}),
    });
  }

  const fallbackMessage =
    typeof body === 'string' && body.trim() !== ''
      ? body.trim()
      : response.statusText || `Request failed with status ${response.status}`;

  return createApiClientError({
    status: response.status,
    code: `HTTP_${response.status}`,
    message: fallbackMessage,
  });
};

const normalizeThrownError = (error: unknown): ApiRequestError => {
  if (isApiClientError(error)) {
    return error;
  }
  if (error instanceof Error) {
    const code = error.name === 'AbortError' ? 'ABORT_ERROR' : 'NETWORK_ERROR';
    return createApiClientError({
      status: 0,
      code,
      message: error.message || 'Network request failed',
    });
  }
  return createApiClientError({
    status: 0,
    code: 'NETWORK_ERROR',
    message: 'Network request failed',
  });
};

const isDirectBodyInit = (value: unknown): value is BodyInit =>
  typeof value === 'string' ||
  value instanceof Blob ||
  value instanceof ArrayBuffer ||
  value instanceof URLSearchParams;

const buildRequestInit = (options: ApiRequestOptions): RequestInit => {
  const headers = new Headers(options.headers);
  let body: BodyInit | undefined;

  if (options.body !== undefined) {
    if (options.body instanceof FormData) {
      body = options.body;
    } else if (isDirectBodyInit(options.body)) {
      body = options.body;
    } else {
      if (!headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      body = JSON.stringify(options.body);
    }
  }

  return {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers,
    ...(body !== undefined ? { body } : {}),
    ...(options.signal !== undefined ? { signal: options.signal } : {}),
  };
};

const executeFetch = async (url: string, init: RequestInit): Promise<Response> => {
  try {
    return await fetch(url, init);
  } catch (error: unknown) {
    throw normalizeThrownError(error);
  }
};

const shouldAttemptRefresh = (path: string, options: ApiRequestOptions, hasRetried: boolean): boolean => {
  if (hasRetried || options.skipAuthRefresh === true) {
    return false;
  }
  const pathname = extractNormalizedPathname(path);
  return !AUTH_REFRESH_EXCLUDED_PATHS.has(pathname);
};

const refreshAuthSession = (): Promise<void> => {
  if (inFlightRefreshPromise !== null) {
    return inFlightRefreshPromise;
  }

  const runRefresh = async (): Promise<void> => {
    try {
      await executeJsonRequest<AuthResponseDto>(
        '/auth/refresh',
        { method: 'POST', skipAuthRefresh: true },
        true,
      );
    } catch (error: unknown) {
      sessionClearHandler?.();
      throw normalizeThrownError(error);
    }
  };

  const promise = runRefresh().finally(() => {
    if (inFlightRefreshPromise === promise) {
      inFlightRefreshPromise = null;
    }
  });

  inFlightRefreshPromise = promise;
  return promise;
};

const executeJsonRequest = async <TResponse>(
  path: string,
  options: ApiRequestOptions = {},
  hasRetried = false,
): Promise<TResponse> => {
  const url = buildApiUrl(path, options.query);
  const init = buildRequestInit(options);
  const response = await executeFetch(url, init);

  if (response.status === 401 && shouldAttemptRefresh(path, options, hasRetried)) {
    await refreshAuthSession();
    return executeJsonRequest<TResponse>(path, options, true);
  }

  if (!response.ok) {
    throw await normalizeHttpError(response);
  }

  const data = await parseResponseBody(response);
  return data as TResponse;
};

export const requestJson = <TResponse>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<TResponse> => executeJsonRequest<TResponse>(path, options, false);
