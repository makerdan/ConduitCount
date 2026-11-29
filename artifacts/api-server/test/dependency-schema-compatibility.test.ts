import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ListAccountLifecycleQueryParams,
  RequestYardMapUploadResponse,
  UploadYardMapImageHeader,
  UploadYardMapImageParams,
} from '@workspace/api-zod';

test('patched Zod generated UUID schemas load and validate path, header and response contracts', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  assert.deepEqual(UploadYardMapImageParams.parse({ uploadId: id }), { uploadId: id });
  assert.equal(UploadYardMapImageParams.safeParse({ uploadId: 'not-a-uuid' }).success, false);
  assert.equal(UploadYardMapImageParams.safeParse({ uploadId: 123 }).success, false);
  assert.deepEqual(UploadYardMapImageHeader.parse({}), {});
  assert.equal(UploadYardMapImageHeader.safeParse({ 'X-Workspace-Id': id }).success, true);
  assert.equal(UploadYardMapImageHeader.safeParse({ 'X-Workspace-Id': 'invalid' }).success, false);
  assert.equal(RequestYardMapUploadResponse.safeParse({ uploadId: id, objectPath: '/objects/map' }).success, true);
  assert.equal(RequestYardMapUploadResponse.safeParse({ uploadId: 'invalid', objectPath: '/objects/map' }).success, false);
});

test('patched Zod generated query schemas retain numeric coercion, defaults and bounds', () => {
  assert.deepEqual(ListAccountLifecycleQueryParams.parse({}), { query: '', status: 'pending', offset: 0 });
  assert.equal(ListAccountLifecycleQueryParams.parse({ offset: '25' }).offset, 25);
  for (const offset of ['not-a-number', '-1', '1.5']) {
    assert.equal(ListAccountLifecycleQueryParams.safeParse({ offset }).success, false);
  }
  assert.equal(ListAccountLifecycleQueryParams.safeParse({ query: 'x'.repeat(201) }).success, false);
});
