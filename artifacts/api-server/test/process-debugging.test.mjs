import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import express from 'express';
import { processCheckpoint, processTracing } from '../src/lib/process-trace.ts';

const development = { NODE_ENV: 'development', PIPEYARD_PROCESS_DEBUG: '1' };
const secret = 'fixture-private-inventory-value';
const idHeader = 'x-pipeyard-request-id';

async function exercise(env, sink) {
  const app = express();
  const rows = [];
  app.use(processTracing(env, sink));
  app.use(express.json());
  app.patch('/api/yard/items/:id', (req, res) => {
    if (!req.get('Authorization')) return res.sendStatus(403);
    processCheckpoint(req, 'authorized');
    processCheckpoint(req, 'validated');
    if (rows.includes(req.body.name)) return res.sendStatus(409);
    processCheckpoint(req, 'persistence-start');
    rows.push(req.body.name);
    processCheckpoint(req, 'persistence-finished');
    res.status(200).json({ fixture: req.body.name });
  });
  const http = app.listen(0, '127.0.0.1');
  await once(http, 'listening');
  try {
    const url = `http://127.0.0.1:${http.address().port}/api/yard/items/${secret}?token=${secret}`;
    const spoof = randomUUID();
    const write = (allowed, name) => fetch(url, {
      method: 'PATCH', body: JSON.stringify({ name }),
      headers: { 'Content-Type': 'application/json', [idHeader]: spoof, ...(allowed ? { Authorization: secret } : {}) },
    });
    const first = await write(false, secret);
    const [second, third] = await Promise.all([write(true, secret), write(true, `${secret}-2`)]);
    const conflict = await write(true, secret);
    const responses = [first, second, third, conflict];
    const ids = responses.map(res => res.headers.get(idHeader));
    assert.ok(!ids.includes(spoof));
    await Promise.all(responses.map(res => res.text()));
    return { statuses: responses.map(res => res.status), ids, rows };
  } finally { await new Promise(resolve => http.close(resolve)); }
}

test('process logs are allowlisted, server-correlated, development only, and cannot change writes', async () => {
  const events = [];
  const collect = event => events.push(event);
  const off = await exercise({ NODE_ENV: 'development' }, collect);
  for (const env of [
    { ...development, NODE_ENV: 'production' }, { ...development, REPLIT_DEPLOYMENT: '1' },
    { ...development, REPLIT_ENVIRONMENT: 'production' },
  ]) assert.deepEqual(await exercise(env, collect), off);
  assert.deepEqual(events, []);
  const on = await exercise(development, collect);
  const broken = await exercise(development, () => { throw new Error(secret); });
  for (const result of [on, broken]) {
    assert.deepEqual(result.statuses, [403, 200, 200, 409]);
    assert.deepEqual(result.rows, off.rows);
    assert.equal(new Set(result.ids).size, 4);
    assert.ok(result.ids.every(Boolean));
  }
  assert.doesNotMatch(JSON.stringify(events), new RegExp(secret));
  for (const event of events) {
    assert.ok(Object.keys(event).every(key => ['operation', 'stage', 'requestId', 'elapsedMs', 'status', 'reason'].includes(key)));
    assert.ok(on.ids.includes(event.requestId));
  }
  const stages = id => events.filter(event => event.requestId === id).map(event => event.stage);
  assert.deepEqual(stages(on.ids[0]), ['request', 'response']);
  assert.deepEqual(stages(on.ids[1]), ['request', 'authorized', 'validated', 'persistence-start', 'persistence-finished', 'response']);
  assert.equal(events.find(event => event.requestId === on.ids[3] && event.stage === 'response').reason, 'conflict');
});
