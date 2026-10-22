import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { probeApiHealth } from "../api-health.mjs";

const body = (text = '{"status":"ok"}', headers = { "content-type": "application/json" }, status = 200) =>
  new Response(text, { headers, status });
const rejects = async (response, code) => {
  await assert.rejects(probeApiHealth({ fetchImpl: async () => response }), error => error.code === code);
};

test("health uses the full shared-proxy route, exact contract and finite cancellation", { timeout: 3000 }, async () => {
  let signal;
  const result = await probeApiHealth({ fetchImpl: async (url, init) => {
    assert.equal(url.href, "http://localhost/api/healthz");
    assert.equal(init.redirect, "error");
    assert.equal(init.method, "GET");
    assert.equal(init.headers.accept, "application/json");
    signal = init.signal;
    assert.equal(signal.aborted, false);
    return body();
  } });
  assert.equal(result.state, "HEALTHY");
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.body, { status: "ok" });
  assert.equal(signal.aborted, true, "transport lifetime ends even after success");
});

test("health rejects HTML-200, malformed, wrong-service and unhealthy bodies", { timeout: 3000 }, async () => {
  await rejects(body("<html>web fallback</html>", { "content-type": "text/html" }), "MEDIA_TYPE");
  await rejects(body('{"status":"ok"}', {}), "MEDIA_TYPE");
  for (const text of ["bad-json", "null", "[]", '{"status":true}', '{"status":"error"}',
    '{"service":"other","status":"ok"}', '{"healthy":true}']) {
    await rejects(body(text), "BODY");
  }
  for (const status of [201, 301, 302, 401, 404, 500, 503]) await rejects(body("{}", {}, status), "STATUS");
  await rejects(body("x".repeat(16385)), "BODY");
  const result = await probeApiHealth({
    fetchImpl: async () => body('{"status":"ok"}', { "content-type": "Application/JSON; charset=utf-8" }),
  });
  assert.equal(result.state, "HEALTHY");
});

test("health input errors never dispatch a request", { timeout: 3000 }, async () => {
  let dispatched = false;
  const fetchImpl = async () => { dispatched = true; return body(); };
  for (const origin of ["not-a-url", "file:///etc/passwd", "https://name:password@example.test",
    "http://localhost:8080/api", "http://localhost:80/?q=1", "http://localhost:80/#fragment"]) {
    await assert.rejects(probeApiHealth({ origin, fetchImpl }), error => error.code === "INPUT");
  }
  for (const timeoutMs of [0, -1, 0.5, Infinity, NaN, 10001, "5000"]) {
    await assert.rejects(probeApiHealth({ timeoutMs, fetchImpl }), error => error.code === "INPUT");
  }
  assert.equal(dispatched, false);
});

test("header deadline aborts the actual request signal without waiting for an uncooperative transport", { timeout: 3000 }, async () => {
  let signal;
  await assert.rejects(probeApiHealth({
    timeoutMs: 50,
    fetchImpl: async (_url, init) => {
      signal = init.signal;
      return new Promise(() => {});
    },
  }), error => error.code === "TIMEOUT");
  assert.equal(signal.aborted, true);
});

async function server(t, handler) {
  const instance = createServer(handler);
  await new Promise((resolve, reject) => {
    instance.once("error", reject);
    instance.listen(0, "127.0.0.1", resolve);
  });
  t.after(async () => {
    // Only connections on this private fixture's server; never a live service.
    instance.closeAllConnections();
    await new Promise(resolve => instance.close(resolve));
  });
  return { instance, origin: `http://127.0.0.1:${instance.address().port}` };
}

test("real response-body deadline cancels a stalled body after headers arrived", { timeout: 5000 }, async t => {
  let headersReceived = false;
  let closed;
  const onClose = new Promise(resolve => { closed = resolve; });
  const fixture = await server(t, (req, res) => {
    assert.equal(req.url, "/api/healthz");
    res.writeHead(200, { "content-type": "application/json" });
    res.write('{"status":');
    res.once("close", closed);
  });
  await assert.rejects(probeApiHealth({
    origin: fixture.origin, timeoutMs: 1500,
    fetchImpl: async (url, init) => {
      const response = await fetch(url, init);
      headersReceived = true;
      return response;
    },
  }), error => error.code === "TIMEOUT");
  assert(headersReceived, "body-timeout proof requires observed client headers, not an assumed startup delay");
  await onClose;
});

test("real redirects and outages fail rather than follow another service", { timeout: 5000 }, async t => {
  let redirectedRequests = 0;
  const destination = await server(t, (_req, res) => {
    redirectedRequests++;
    res.end('{"status":"ok"}');
  });
  const fixture = await server(t, (_req, res) => {
    res.writeHead(302, { location: `${destination.origin}/api/healthz` });
    res.end();
  });
  await assert.rejects(probeApiHealth({ origin: fixture.origin }), error => error.code === "REQUEST");
  assert.equal(redirectedRequests, 0);
  await assert.rejects(probeApiHealth({
    fetchImpl: async () => { throw new TypeError("connection refused"); },
  }), error => error.code === "REQUEST");
});
