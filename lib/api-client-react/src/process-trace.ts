const localOperations = [
  "catalog-save", "admin-catalog-save", "catalog-import", "photo-transfer",
  "map-site-save", "map-satellite-save", "map-pin", "map-view", "shelf-save",
  "count-save", "admin-count-save", "session-save", "yard-name", "preferences",
  "photo-set-create", "photo-set-save", "photo-apply", "barcode-scan", "barcode-camera", "label-output",
  "pdf-export", "spreadsheet-export", "count-draft", "yard-selection", "orientation",
] as const;

const routes = [
  ["catalog-import", /^\/api\/yard\/items\/import(?:-supplied)?\/?$/],
  ["catalog-api", /^\/api\/yard\/items(?:\/[^/]+)?\/?$/],
  ["preferences", /^\/api\/yard\/personal-settings\/?$/],
  ["yard-name", /^\/api\/yard\/personal-name\/?$/],
  ["yard-workspace", /^\/api\/yard\/(?:workspaces|workspace-invitations)(?:\/[^/]+){0,3}\/?$/],
  ["shelf-save", /^\/api\/yard\/shelves(?:\/[^/]+)?\/?$/],
  ["barcode-scan", /^\/api\/yard\/(?:barcodes\/resolve|sessions\/[^/]+\/scan-shelf)\/?$/],
  ["photo-apply", /^\/api\/yard\/photo-sets\/[^/]+\/apply\/?$/],
  ["photo-set-save", /^\/api\/yard\/(?:photo-sets\/[^/]+|sessions\/[^/]+\/photo-sets)\/?$/],
  ["count-save", /^\/api\/yard\/sessions\/[^/]+(?:\/locations\/[^/]+)?\/items\/[^/]+\/?$/],
  ["map-pin", /^\/api\/yard\/sessions\/[^/]+\/map-sources\/[^/]+\/pins(?:\/[^/]+)?\/?$/],
  ["map-view", /^\/api\/yard\/(?:sessions\/[^/]+\/maps\/[^/]+|maps(?:\/[^/]+\/image)?)\/?$/],
  ["map-transfer", /^\/api\/yard\/maps\/image-upload(?:\/[^/]+)?\/?$/],
  ["session-save", /^\/api\/yard\/sessions(?:\/[^/]+)?\/?$/],
  ["photo-transfer", /^\/api\/storage\/(?:uploads\/request-url|objects\/.+)\/?$/],
  ["yard-summary", /^\/api\/yard\/summary\/?$/],
] as const;

export type ProcessOperation = typeof localOperations[number] | typeof routes[number][0];
const operations = new Set<string>([...localOperations, ...routes.map(([name]) => name)]);
const stages = ["control", "start", "blocked", "validated", "request", "response", "failed", "accepted",
  "refresh-start", "refresh-finished", "refresh-failed", "draft-updated", "transfer-start",
  "done", "cancelled", "retry", "prepared", "ui-updated"] as const;
const reasons = ["available", "pending", "validation", "permission", "conflict", "not-found",
  "network", "storage", "cancelled", "timeout", "unexpected", "unknown-outcome", "decode",
  "yard-change", "unchanged", "not-ready", "popup-blocked", "draft", "no-refetch", "partial", "auth-unavailable"] as const;
export type ProcessStage = typeof stages[number];
export type ProcessReason = typeof reasons[number];
type Event = { operation: ProcessOperation; stage: ProcessStage; attemptId: string; elapsedMs: number;
  reason?: ProcessReason; requestId?: string; status?: number };
export type ProcessTrace = (stage: ProcessStage, reason?: ProcessReason, status?: number, requestId?: string) => void;
const noop: ProcessTrace = () => {};
export const isProcessTracing = () => sink !== undefined;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const processTraceHeader = "x-pipeyard-request-id";
const receipts = new WeakMap<object, { status: number; requestId: string }>();
let sink: ((event: Event) => void) | undefined;

export function rememberProcessReceipt(value: unknown, status: number, requestId?: string) {
  if (sink && typeof value === "object" && value !== null && requestId && uuid.test(requestId)) {
    receipts.set(value, { status, requestId });
  }
}

export function markProcessResponse(trace: ProcessTrace, stage: ProcessStage, value: unknown, reason?: ProcessReason) {
  const receipt = typeof value === "object" && value !== null ? receipts.get(value) : undefined;
  trace(stage, reason, receipt?.status, receipt?.requestId);
}

export function configureProcessTrace(development: boolean, optIn: boolean, write: (event: Event) => void) {
  sink = development && optIn ? write : undefined;
}

export function beginProcess(operation: ProcessOperation): ProcessTrace {
  if (!sink || !operations.has(operation)) return noop;
  try {
    const attemptId = crypto.randomUUID();
    const started = performance.now();
    let count = 0;
    return (stage, reason, status, requestId) => {
      try {
        if (!sink || !stages.includes(stage) || count++ >= 32) return;
        sink({ operation, stage, attemptId, elapsedMs: Math.min(600000, Math.max(0, Math.round(performance.now() - started))),
          ...(reason && reasons.includes(reason) ? { reason } : {}),
          ...(Number.isInteger(status) && status! >= 100 && status! <= 599 ? { status } : {}),
          ...(typeof requestId === "string" && uuid.test(requestId) ? { requestId } : {}) });
      } catch { /* Diagnostics cannot break the caller. */ }
    };
  } catch { return noop; }
}

export function apiProcessOperation(url: string) {
  if (!sink || typeof window === "undefined") return undefined;
  try {
    const target = new URL(url, window.location.href);
    if (target.origin !== window.location.origin) return undefined;
    return routes.find(([, path]) => path.test(target.pathname))?.[0];
  } catch { return undefined; }
}

export function traceApiRequest(operation: ProcessOperation | undefined, linked?: ProcessTrace) {
  if (!operation) return noop;
  const trace = beginProcess(operation);
  return ((...args: Parameters<ProcessTrace>) => {
    trace(...args);
    try { linked?.(...args); } catch { /* Keep request behavior unchanged. */ }
  }) satisfies ProcessTrace;
}

export function processStatusReason(status: number): ProcessReason {
  if (status === 401 || status === 403) return "permission";
  if (status === 409 || status === 412) return "conflict";
  if (status === 404) return "not-found";
  if ([400, 413, 415, 422].includes(status)) return "validation";
  return "unknown-outcome";
}
