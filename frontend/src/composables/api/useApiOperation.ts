import { computed, ref, shallowRef, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import { createApiClientError, isApiClientError, type ApiClientError } from '@/types/api';

export type ApiOperationStatus = 'idle' | 'loading' | 'success' | 'error';

export interface ApiOperation<TArgs extends readonly unknown[], TResult> {
  readonly data: ShallowRef<TResult | null>;
  readonly status: Ref<ApiOperationStatus>;
  readonly isLoading: ComputedRef<boolean>;
  readonly error: ShallowRef<ApiClientError | null>;
  readonly execute: (...args: TArgs) => Promise<TResult>;
  readonly reset: () => void;
}

const normalizeOperationError = (error: unknown): ApiClientError => {
  if (isApiClientError(error)) {
    return error;
  }
  if (error instanceof Error) {
    return createApiClientError({
      status: 0,
      code: 'UNKNOWN_ERROR',
      message: error.message || 'Request failed',
    });
  }
  return createApiClientError({
    status: 0,
    code: 'UNKNOWN_ERROR',
    message: 'Request failed',
  });
};

export const useApiOperation = <TArgs extends readonly unknown[], TResult>(
  runner: (...args: TArgs) => Promise<TResult>,
): ApiOperation<TArgs, TResult> => {
  const data = shallowRef<TResult | null>(null);
  const status = ref<ApiOperationStatus>('idle');
  const error = shallowRef<ApiClientError | null>(null);
  const isLoading = computed(() => status.value === 'loading');

  let activeRequestId = 0;

  const execute = async (...args: TArgs): Promise<TResult> => {
    activeRequestId += 1;
    const requestId = activeRequestId;
    status.value = 'loading';
    error.value = null;

    try {
      const result = await runner(...args);
      if (requestId === activeRequestId) {
        data.value = result;
        status.value = 'success';
      }
      return result;
    } catch (caught: unknown) {
      const normalizedError = normalizeOperationError(caught);
      if (requestId === activeRequestId) {
        error.value = normalizedError;
        status.value = 'error';
      }
      throw normalizedError;
    }
  };

  const reset = (): void => {
    activeRequestId += 1;
    data.value = null;
    status.value = 'idle';
    error.value = null;
  };

  return {
    data,
    status,
    isLoading,
    error,
    execute,
    reset,
  };
};
