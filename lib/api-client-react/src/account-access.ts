// Client containment only. The API independently authorizes every request.
type AccessFailure = { status?: string; unavailable?: boolean };
let failure: AccessFailure | null = null;
let generation = 0;
const subscribers = new Set<() => void>();
export const accountAccessSnapshot = () => failure;
export const accountAccessGeneration = () => generation;
export function subscribeAccountAccess(listener: () => void) {
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
}
export function denyAccountAccess(value: AccessFailure) {
  failure = value;
  generation += 1;
  for (const listener of subscribers) listener();
}
export function resetAccountAccess() {
  failure = null;
  for (const listener of subscribers) listener();
}
export function assertAccountRequestAllowed(url: string) {
  if (failure && /\/api\//.test(url) && !/\/api\/account\/status(?:[?#]|$)/.test(url)) {
    throw new Error("Application access is blocked. Recheck your account status before continuing.");
  }
}
