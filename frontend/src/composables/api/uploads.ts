import type { UploadedImageDto } from '@/types/api';
import { buildApiUrl, requestJson } from './api-client';
import { useApiOperation, type ApiOperation } from './useApiOperation';

export const usePostUploadImage = (): ApiOperation<[file: Blob | File], UploadedImageDto> =>
  useApiOperation((file: Blob | File) => {
    const formData = new FormData();
    formData.append('file', file);
    return requestJson<UploadedImageDto>('/uploads/image', {
      method: 'POST',
      body: formData,
    });
  });

export const resolveAssetUrl = (url: string | null | undefined): string | null => {
  if (url === null || url === undefined) {
    return null;
  }
  const trimmed = url.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.startsWith('/assets/')) {
    return buildApiUrl(trimmed);
  }
  return trimmed;
};
