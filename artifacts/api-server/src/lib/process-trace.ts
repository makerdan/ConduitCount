import { randomUUID } from "node:crypto";
import type { Request, RequestHandler } from "express";

const route = /^\/api\/(?:yard\/(?:items|personal-settings|personal-name|workspaces|workspace-invitations|sessions|photo-sets|shelves|maps|barcodes|summary)(?:\/|$)|storage\/(?:uploads\/request-url|objects\/))/;
const stages = new Set(["authorized", "validated", "persistence-start", "persistence-finished"]);
const incoming = new WeakMap<Request, (stage: string) => void>();

export function processCheckpoint(req: Request, stage: "authorized" | "validated" | "persistence-start" | "persistence-finished") {
  if (stages.has(stage)) incoming.get(req)?.(stage);
}

function reason(status: number) {
  if ([401, 403].includes(status)) return "permission";
  if ([400, 413, 415, 422].includes(status)) return "validation";
  if ([409, 412].includes(status)) return "conflict";
  if (status === 404) return "not-found";
  return status >= 500 ? "unknown-outcome" : undefined;
}

// Use the underlying Pino logger, not the request child: its bindings include
// the existing HTTP summary fields, which aren't part of this allowlist.
export function processTracing(env: NodeJS.ProcessEnv, write: (event: object) => void): RequestHandler {
  const enabled = env.NODE_ENV === "development" && env.PIPEYARD_PROCESS_DEBUG === "1" &&
    env.REPLIT_DEPLOYMENT !== "1" && env.REPLIT_ENVIRONMENT !== "production";
  return (req, res, next) => {
    if (enabled) {
      try {
        if (route.test(req.path)) {
          const requestId = randomUUID();
          const started = performance.now();
          let count = 0;
          function emit(stage: string, status?: number, why?: string) {
            try {
              if (count++ >= 16) return;
              write({ operation: "pipeyard-api", stage, requestId,
                elapsedMs: Math.min(600000, Math.max(0, Math.round(performance.now() - started))),
                ...(status === undefined ? {} : { status }), ...(why ? { reason: why } : {}) });
            } catch { /* A diagnostic sink must not interrupt a request. */ }
          }
          res.setHeader("x-pipeyard-request-id", requestId);
          incoming.set(req, emit);
          emit("request");
          res.once("finish", () => emit("response", res.statusCode, reason(res.statusCode)));
          res.once("close", () => { if (!res.writableFinished) emit("failed", undefined, "unknown-outcome"); });
        }
      } catch { /* Request execution does not depend on diagnostics. */ }
    }
    next();
  };
}
