#!/usr/bin/env node
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";

export class HealthProbeError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "HealthProbeError";
    this.code = code;
  }
}

const fail = (code, message) => { throw new HealthProbeError(code, message); };
const JSON_MEDIA_TYPE = /^application\/(?:json|[a-z0-9!#$&^_.+-]+\+json)$/i;
const BODY_LIMIT = 16384;

/**
 * A read-only proxy request, not a direct listener probe or DB readiness claim.
 * The origin parameter is for isolated tests; the CLI always uses the local proxy.
 * Cancellation covers response headers AND the full bounded response body.
 */
export async function probeApiHealth({
  origin = "http://localhost:80",
  timeoutMs = 5000,
  fetchImpl = globalThis.fetch,
} = {}) {
  let base;
  try { base = new URL(origin); }
  catch { fail("INPUT", "Health origin must be an HTTP(S) origin."); }
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password ||
      base.pathname !== "/" || base.search || base.hash) {
    fail("INPUT", "Health origin must not contain credentials, a path, query or fragment.");
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 10000) {
    fail("INPUT", "Health timeout must be integer milliseconds in 1..10000.");
  }
  if (typeof fetchImpl !== "function") fail("INPUT", "Fetch capability is unavailable.");

  const controller = new AbortController();
  const started = performance.now();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new HealthProbeError("TIMEOUT", "Routed API health deadline expired.");
      // Settle the caller even if an injected/nonstandard transport ignores abort.
      reject(error);
      controller.abort(error);
    }, timeoutMs);
  });
  const request = async () => {
    const response = await fetchImpl(new URL("/api/healthz", base), {
      method: "GET", redirect: "error", cache: "no-store", signal: controller.signal,
      headers: { accept: "application/json" },
    });
    if (response.status !== 200 || response.redirected) {
      fail("STATUS", "Routed API health requires HTTP 200 without redirects.");
    }
    const contentType = response.headers.get("content-type") ?? "";
    if (!JSON_MEDIA_TYPE.test(contentType.split(";", 1)[0].trim())) {
      fail("MEDIA_TYPE", "Routed API health did not return a JSON media type.");
    }
    if (!response.body) fail("BODY", "Routed API health has no response body.");
    const reader = response.body.getReader();
    const chunks = [];
    let bytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > BODY_LIMIT) fail("BODY", "Routed API health body exceeded 16384 bytes.");
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    let body;
    try { body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))); }
    catch { fail("BODY", "Routed API health body is not valid UTF-8 JSON."); }
    // This is the existing HealthCheckResponse contract. Do not accept HTML,
    // arrays, unrelated-service envelopes, truthy values or unhealthy statuses.
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).length !== 1 || body.status !== "ok") {
      fail("BODY", 'Routed API health must match { "status": "ok" }.');
    }
    return {
      tool: "api-health", state: "HEALTHY", path: "/api/healthz",
      statusCode: response.status, contentType, body,
      elapsedMs: Math.round(performance.now() - started),
    };
  };
  try {
    return await Promise.race([request(), deadline]);
  } catch (error) {
    if (error instanceof HealthProbeError) throw error;
    throw new HealthProbeError("REQUEST", "Routed API health request failed or redirected.");
  } finally {
    clearTimeout(timer);
    controller.abort(); // Also cancels rejected status/media/oversize response bodies.
  }
}

async function main() {
  if (process.argv.length !== 2) fail("INPUT", "This command takes no arguments; it probes the local shared proxy.");
  console.log(JSON.stringify(await probeApiHealth()));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(JSON.stringify({
      tool: "api-health", state: "UNHEALTHY", path: "/api/healthz",
      code: error.code ?? "UNKNOWN", reason: error.message,
    }));
    process.exitCode = 1;
  });
}
