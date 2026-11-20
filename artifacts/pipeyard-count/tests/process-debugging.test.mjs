import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { configureProcessTrace as configureRuntime } from '@workspace/api-client-react';
import { customFetch } from '../../../lib/api-client-react/src/custom-fetch.ts';
import { beginProcess, configureProcessTrace, markProcessResponse } from '../../../lib/api-client-react/src/process-trace.ts';
import { blockYardWrites } from '../../../lib/api-client-react/src/yard-selection.ts';
import { yardSyncFixture } from './fixtures/yard-sync.mjs';
import { observeRefresh } from '../src/lib/process-debug.ts';

test('fetch traces isolate overlapping requests and retries and omit private values', async t => {
  const events = [];
  const body = '{"name":"private-name","key":"secret-token"}';
  const ids = Array.from({ length: 3 }, () => randomUUID());
  let calls = 0;
  const originalWindow = globalThis.window;
  const storage = { getItem: () => null };
  globalThis.window = { location: new URL('https://example.test/catalog'), localStorage: storage, sessionStorage: storage };
  t.after(() => { globalThis.window = originalWindow; configureProcessTrace(false, false, () => {}); });
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options.body, body);
    assert.equal(options.headers.has('x-pipeyard-request-id'), false);
    const attempt = calls++;
    if (attempt === 0) await new Promise(resolve => setImmediate(resolve));
    return new Response(body, { status: attempt === 0 ? 409 : 200, headers: {
      'Content-Type': 'application/json', 'x-pipeyard-request-id': ids[attempt],
    } });
  });
  const request = (trace, url = '/api/yard/items/private-row?name=private-name') =>
    customFetch(url, { method: 'PATCH', body, processTrace: trace });
  configureProcessTrace(true, false, event => events.push(event));
  await assert.rejects(request(beginProcess('catalog-save')), { status: 409 });
  configureProcessTrace(false, true, event => events.push(event));
  await request(beginProcess('catalog-save'));
  assert.deepEqual(events, []);
  calls = 0;
  configureProcessTrace(true, true, event => events.push(event));
  const first = beginProcess('catalog-save'), other = beginProcess('catalog-save');
  first('start'); other('start');
  await Promise.all([assert.rejects(request(first), { status: 409 }), request(other)]);
  const retry = beginProcess('catalog-save');
  retry('start');
  const result = await request(retry);
  markProcessResponse(retry, 'accepted', result);
  const actionEvents = events.filter(event => event.operation === 'catalog-save');
  const byAttempt = new Map(actionEvents.filter(event => event.stage === 'response').map(event => [event.attemptId, event]));
  assert.equal(byAttempt.size, 3);
  assert.deepEqual(new Set([...byAttempt.values()].map(event => event.requestId)), new Set(ids));
  assert.equal([...byAttempt.values()].find(event => event.status === 409).reason, 'conflict');
  assert.equal(actionEvents.find(event => event.stage === 'accepted').requestId, ids[2]);
  blockYardWrites(true);
  try { await assert.rejects(request(beginProcess('catalog-save')), /Yard selection changed/); }
  finally { blockYardWrites(false); }
  assert.equal(calls, 3, 'a blocked save never fetches');
  assert.ok(events.some(event => event.stage === 'blocked' && event.reason === 'yard-change' && !event.requestId));
  const before = events.length;
  await request(retry, 'https://third-party.test/api/yard/items/private-row');
  assert.equal(events.length, before);
  assert.doesNotMatch(JSON.stringify(events), /private-|secret-token|https:/);
  configureProcessTrace(true, true, () => { throw new Error('private-name'); });
  assert.deepEqual(await request(retry), JSON.parse(body));
  assert.equal(calls, 5);
});

test('accepted writes can have failed refreshes without changing invalidation semantics', async () => {
  const key = ['catalog'];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const observer = new QueryObserver(client, { queryKey: key, queryFn: async () => { throw new Error('secret refresh error'); } });
  const stop = observer.subscribe(() => {});
  const events = [];
  configureRuntime(true, true, event => events.push(event));
  try {
    const trace = (stage, reason) => events.push({ stage, reason });
    trace('accepted');
    await observeRefresh(trace, client, [key], () => client.invalidateQueries({ queryKey: key }));
    assert.equal(observer.getCurrentResult().isError, true);
    assert.deepEqual(events.map(event => event.stage), ['accepted', 'refresh-start', 'refresh-failed']);
    assert.doesNotMatch(JSON.stringify(events), /secret/);
  } finally { stop(); client.clear(); configureRuntime(false, false, () => {}); }
});

test('Catalog keyboard Save keeps rejection and post-write refresh failure separate', { timeout: 90_000 }, async () => {
  await yardSyncFixture(async ({ context, first, origin, errors }) => {
    const item = {
      id: '9d1d566f-050e-49b3-89b1-58a6b16048d4', vendor: 'Private fixture vendor',
      sku: 'TRACE-PRIVATE-SKU', description: 'Fixture pipe', expandedDescription: '',
      idNotes: null, images: [], unitLength: 10, liftSizes: [],
      createdAt: '2026-01-01', updatedAt: '2026-01-01',
    };
    const requestIds = [randomUUID(), randomUUID()];
    let writes = 0;
    let stored = item;
    await context.addInitScript(() => {
      sessionStorage.setItem('pipeyard.processDebug', '1');
      window.processFixtureEvents = [];
      console.debug = (tag, event) => {
        if (tag === '[pipeyard-process]') window.processFixtureEvents.push(event);
      };
    });
    await context.route('**/api/yard/items**', async route => {
      const request = route.request(), { pathname } = new URL(request.url());
      if (pathname === '/api/yard/items' && request.method() === 'GET') {
        return writes < 2 ? route.fulfill({ json: [stored] })
          : route.fulfill({ status: 503, json: { error: 'Private refresh failure' } });
      }
      if (pathname !== `/api/yard/items/${item.id}` || request.method() !== 'PATCH') return route.fallback();
      const headers = { 'x-pipeyard-request-id': requestIds[writes++] };
      if (writes === 1) return route.fulfill({ status: 409, headers, json: { error: 'Private rejection' } });
      stored = { ...stored, ...request.postDataJSON() };
      return route.fulfill({ json: stored, headers });
    });
    await first.goto(`${origin}/catalog`);
    await first.getByTestId(`button-edit-item-${item.id}`).click();
    const form = first.getByRole('dialog', { name: 'Edit catalog item' });
    const save = form.getByTestId('button-save-item');
    const description = form.getByTestId('input-item-description');
    const waitForTrace = (stage, requestId) => first.waitForFunction(({ stage, requestId }) =>
      window.processFixtureEvents.some(event => event.operation === 'catalog-save' &&
        event.stage === stage && (!requestId || requestId === event.requestId)), { stage, requestId });
    await description.fill('');
    await save.press('Enter');
    await waitForTrace('blocked');
    assert.equal(writes, 0);
    await description.fill('Private changed description');
    await save.press('Enter');
    await waitForTrace('failed', requestIds[0]);
    assert.equal(await form.isVisible(), true);
    assert.equal(stored.description, item.description);
    await first.waitForFunction(() => !document.querySelector('[data-testid="button-save-item"]')?.disabled);
    await save.press('Enter');
    await waitForTrace('accepted', requestIds[1]);
    await waitForTrace('refresh-failed');
    await form.waitFor({ state: 'hidden' });
    await first.getByText('Item details saved.', { exact: true }).waitFor();
    await first.getByTestId('text-catalog-refresh-error').waitFor();
    await first.getByTestId(`card-item-${item.id}`).getByText(stored.description, { exact: true }).waitFor();
    const events = await first.evaluate(() => window.processFixtureEvents);
    const actions = events.filter(event => event.operation === 'catalog-save');
    const rejected = actions.find(event => event.stage === 'failed' && event.requestId === requestIds[0]);
    const accepted = actions.find(event => event.stage === 'accepted' && event.requestId === requestIds[1]);
    assert.equal(rejected.reason, 'conflict');
    assert.notEqual(rejected.attemptId, accepted.attemptId);
    assert.ok(actions.some(event => event.attemptId === accepted.attemptId && event.stage === 'refresh-failed'));
    const stages = actions.filter(event => event.attemptId === accepted.attemptId).map(event => event.stage);
    assert.deepEqual(stages.slice(stages.indexOf('accepted')), ['accepted', 'ui-updated', 'refresh-start', 'refresh-failed']);
    assert.ok(!actions.some(event => event.attemptId === rejected.attemptId && event.stage === 'accepted'));
    assert.equal(writes, 2);
    assert.equal(stored.description, 'Private changed description');
    assert.doesNotMatch(JSON.stringify(events), /Private |TRACE-PRIVATE-SKU|9d1d566f/);
    assert.deepEqual(errors, []);
  });
});
