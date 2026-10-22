/** Fail rather than choose a fallback or bind a different service's port. */
export function runtimePort(raw: string | undefined): number {
  if (!raw || !/^\d+$/.test(raw)) {
    throw new Error("PORT must be an explicit decimal TCP port in 1..65535.");
  }
  const port = Number(raw);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an explicit decimal TCP port in 1..65535.");
  }
  return port;
}
