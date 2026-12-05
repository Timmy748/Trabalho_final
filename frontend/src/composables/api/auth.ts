import type {
  AuthResponseDto,
  LoginRequest,
  LogoutRequest,
  LogoutResponseDto,
  RefreshRequest,
  RegisterRequest,
} from '@/types/api';
import { requestJson } from './api-client';
import { useApiOperation, type ApiOperation } from './useApiOperation';
import { useAuthSession } from './useAuthSession';

const executeAuthSessionRequest = async (
  path: string,
  body?: unknown,
): Promise<AuthResponseDto> => {
  const result = await requestJson<AuthResponseDto>(path, {
    method: 'POST',
    ...(body !== undefined ? { body } : {}),
  });
  useAuthSession().setSessionUser(result.user);
  return result;
};

export const usePostAuthRegister = (): ApiOperation<[body: RegisterRequest], AuthResponseDto> =>
  useApiOperation((body: RegisterRequest) => executeAuthSessionRequest('/auth/register', body));

export const usePostAuthLogin = (): ApiOperation<[body: LoginRequest], AuthResponseDto> =>
  useApiOperation((body: LoginRequest) => executeAuthSessionRequest('/auth/login', body));

export const usePostAuthRefresh = (): ApiOperation<[body?: RefreshRequest], AuthResponseDto> =>
  useApiOperation((body?: RefreshRequest) => executeAuthSessionRequest('/auth/refresh', body));

export const usePostAuthLogout = (): ApiOperation<[body?: LogoutRequest], LogoutResponseDto> =>
  useApiOperation(async (body?: LogoutRequest): Promise<LogoutResponseDto> => {
    const result = await requestJson<LogoutResponseDto>('/auth/logout', {
      method: 'POST',
      ...(body !== undefined ? { body } : {}),
    });
    useAuthSession().clearSession();
    return result;
  });
