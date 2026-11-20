import { useEffect, useRef } from 'react';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { ApiError, beginProcess, isProcessTracing, markProcessResponse, processStatusReason, type ProcessOperation, type ProcessReason, type ProcessTrace } from '@workspace/api-client-react';
import { isCancelledError } from '@tanstack/react-query';

export function useProcessControl(operation: ProcessOperation, visible: boolean, blocked?: ProcessReason) {
  const previous = useRef('');
  useEffect(() => {
    const state = visible ? blocked ?? 'available' : '';
    const key = state ? `${operation}:${state}` : '';
    if (previous.current === key) return;
    previous.current = key;
    if (visible) beginProcess(operation)('control', blocked ?? 'available');
  }, [operation, visible, blocked]);
}

export function processFailure(trace: ProcessTrace, cause: unknown) {
  const status = cause instanceof ApiError ? cause.status : undefined;
  markProcessResponse(trace, 'failed', cause, status ? processStatusReason(status) : 'unknown-outcome');
}

export function processAccepted(trace: ProcessTrace, result: unknown) {
  markProcessResponse(trace, 'accepted', result);
}

// Attach observation to the exact fetch promises started by the unmodified
// invalidation. React Query's default invalidate promise swallows fetch errors.
export function observeRefresh<T>(trace: ProcessTrace, client: QueryClient, keys: QueryKey[], refresh: () => T): T {
  if (!isProcessTracing()) return refresh();
  trace('refresh-start');
  const result = refresh();
  try {
    const pending = new Set(keys.flatMap(queryKey => client.getQueryCache().findAll({ queryKey }))
      .flatMap(query => query.state.fetchStatus !== 'idle' && query.promise ? [query.promise] : []));
    if (!pending.size) trace('refresh-finished', 'no-refetch');
    else void Promise.allSettled(pending).then(results => {
      const rejected = results.find(result => result.status === 'rejected');
      if (rejected?.status === 'rejected') {
        if (isCancelledError(rejected.reason)) trace('refresh-failed', 'cancelled');
        else trace('refresh-failed', 'unknown-outcome');
      } else trace('refresh-finished');
    });
  } catch { /* Diagnostics cannot alter query behavior. */ }
  return result;
}

export function invalidateForProcess(trace: ProcessTrace, client: QueryClient, ...keys: QueryKey[]) {
  return observeRefresh(trace, client, keys, () => Promise.all(keys.map(queryKey => client.invalidateQueries({ queryKey }))));
}
