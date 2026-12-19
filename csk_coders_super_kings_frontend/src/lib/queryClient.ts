import { QueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api/api';

/** Retry network blips and server errors once; never retry 4xx (they won't change). */
export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: (failureCount, error) =>
          !(error instanceof ApiError && error.status < 500) && failureCount < 1,
        refetchOnWindowFocus: false,
      },
      mutations: { retry: false },
    },
  });
}
