import { ApiError, getSelectedYard, getGetCountSessionForAccountQueryKey, getListCountPhotoSetsQueryKey } from '@workspace/api-client-react';

const refreshMs = 5000;
export const deniedCountAccess = (error: unknown) => error instanceof ApiError && [401, 403, 404].includes(error.status);
export const countConflict = (error: unknown) => error instanceof ApiError && error.status === 409 &&
  (error.data as { code?: string } | null)?.code === 'count_conflict';
export const revisionOf = (row?: { revision?: string; updatedAt?: string }) => row?.revision ?? row?.updatedAt ?? 'absent';
export const matchCountRevision = (revision: string) => ({ 'If-Match': `"${revision}"` });
export const sessionCountKey = (id: string) => [...getGetCountSessionForAccountQueryKey(id), getSelectedYard()];
export const sessionPhotoKey = (id: string) => [...getListCountPhotoSetsQueryKey(id), getSelectedYard()];
export const sessionYardHeaders = () => ({ 'x-workspace-id': getSelectedYard() ?? '', 'x-count-scope': 'selected' });
export const countRefreshSignal = (signal: AbortSignal) => AbortSignal.any([signal, AbortSignal.timeout(4500)]);

export function sharedRefresh(enabled: boolean) {
  return {
    retry: false as const,
    refetchInterval: (query: { state: { error: unknown } }) => enabled && !deniedCountAccess(query.state.error) ? refreshMs : false as const,
    refetchIntervalInBackground: enabled,
    refetchOnWindowFocus: (query: { state: { error: unknown } }) => enabled && !deniedCountAccess(query.state.error),
    refetchOnReconnect: (query: { state: { error: unknown } }) => enabled && !deniedCountAccess(query.state.error),
  };
}
