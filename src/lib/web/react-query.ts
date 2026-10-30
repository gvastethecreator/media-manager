import { MutationCache, QueryClient } from '@tanstack/react-query';
import { shouldRetryApiError } from '@/lib/api/client';
import { navigationKeys } from '@/lib/api/navigation';
import { serverLogger } from '@/lib/logger/server-logger';

const _queryLogger = serverLogger.withContext('ReactQuery');

export const queryClient: QueryClient = new QueryClient({
	// Sidebar counters come from one cached navigation query; any settled mutation may change them.
	mutationCache: new MutationCache({
		onSettled: () => queryClient.invalidateQueries({ queryKey: navigationKeys.all }),
	}),
	defaultOptions: {
		queries: {
			staleTime: 1000 * 60, // 1 minuto
			gcTime: 1000 * 60 * 5, // 5 minutos
			retry: (failureCount, error) => shouldRetryApiError(failureCount, error, 2),
			retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30_000),
		},
		mutations: {
			// A mutation response can be lost after the server commits. Keep every
			// mutation single-shot unless its own endpoint defines durable replay.
			retry: false,
		},
	},
});
