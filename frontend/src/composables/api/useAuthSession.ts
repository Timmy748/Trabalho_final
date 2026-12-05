import { computed, ref, type ComputedRef, type Ref } from 'vue';
import {
  isApiClientError,
  type ApiClientError,
  type PublicUserDto,
  type UserWithActivePlanDto,
} from '@/types/api';
import { requestJson, setSessionClearHandler } from './api-client';

export interface AuthSession {
  readonly user: Ref<UserWithActivePlanDto | null>;
  readonly isAuthenticated: ComputedRef<boolean>;
  readonly isAdmin: ComputedRef<boolean>;
  readonly isBootstrapping: Ref<boolean>;
  readonly sessionError: Ref<ApiClientError | null>;
  readonly bootstrapSession: () => Promise<UserWithActivePlanDto | null>;
  readonly setSessionUser: (nextUser: UserWithActivePlanDto | PublicUserDto | null) => void;
  readonly clearSession: () => void;
}

const user = ref<UserWithActivePlanDto | null>(null);
const isBootstrapping = ref(false);
const sessionError = ref<ApiClientError | null>(null);

const isAuthenticated = computed(() => user.value !== null);
const isAdmin = computed(() => user.value?.role === 'admin');

let inFlightBootstrap: Promise<UserWithActivePlanDto | null> | null = null;
let sessionVersion = 0;

const toUserWithActivePlan = (
  candidate: UserWithActivePlanDto | PublicUserDto,
): UserWithActivePlanDto =>
  'active_plan' in candidate ? candidate : { ...candidate, active_plan: null };

const setSessionUser = (nextUser: UserWithActivePlanDto | PublicUserDto | null): void => {
  sessionVersion += 1;
  user.value = nextUser === null ? null : toUserWithActivePlan(nextUser);
  sessionError.value = null;
};

const clearSession = (): void => {
  sessionVersion += 1;
  user.value = null;
  sessionError.value = null;
};

setSessionClearHandler(clearSession);

const bootstrapSession = (): Promise<UserWithActivePlanDto | null> => {
  if (inFlightBootstrap !== null) {
    return inFlightBootstrap;
  }

  const startVersion = sessionVersion;
  isBootstrapping.value = true;
  sessionError.value = null;

  const runBootstrap = async (): Promise<UserWithActivePlanDto | null> => {
    try {
      const currentUser = await requestJson<UserWithActivePlanDto>('/users/me');
      if (sessionVersion === startVersion) {
        user.value = currentUser;
        sessionError.value = null;
      }
      return currentUser;
    } catch (error: unknown) {
      if (sessionVersion === startVersion) {
        user.value = null;
        if (isApiClientError(error) && error.status !== 401) {
          sessionError.value = error;
        } else {
          sessionError.value = null;
        }
      }
      return null;
    }
  };

  const promise = runBootstrap().finally(() => {
    isBootstrapping.value = false;
    if (inFlightBootstrap === promise) {
      inFlightBootstrap = null;
    }
  });

  inFlightBootstrap = promise;
  return promise;
};

export const useAuthSession = (): AuthSession => ({
  user,
  isAuthenticated,
  isAdmin,
  isBootstrapping,
  sessionError,
  bootstrapSession,
  setSessionUser,
  clearSession,
});
