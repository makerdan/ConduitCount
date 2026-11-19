import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const component = await readFile(
  new URL("../src/components/PhotoPileCounter.tsx", import.meta.url),
  "utf8",
);
const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
const upload = await readFile(new URL("../src/lib/physical-photo-upload.ts", import.meta.url), "utf8");

test("photo pile counting is integrated with the active session location", () => {
  assert.match(app, /<PhotoPileCounter/);
  assert.match(app, /photoReviewTarget \? photoReviewTarget\.locationId : activeLocation\?\.id \?\? null/);
  assert.match(app, /locationId=\{photoLocationId\}/);
  assert.match(app, /readOnly=\{detail\.data\.status === 'completed'\}/);
});

test("photo sets offer deterministic strips and a manually composed board", () => {
  assert.match(component, /\["horizontal", "vertical", "manual"\] as const/);
  assert.match(component, /`button-layout-\$\{mode\}`/);
  assert.match(component, /placementDefaults/);
  assert.match(component, /data-testid="photo-board"/);
  assert.match(component, /data-photo-control="move"/);
  assert.match(component, /data-photo-control="resize"/);
});

test("pins are human placed, editable, keyboard movable, and explicitly mapped", () => {
  assert.match(component, /button-place-pin/);
  assert.match(component, /onPointerMove/);
  assert.match(component, /ArrowLeft/);
  assert.match(component, /input-pin-label-/);
  assert.match(component, /input-pin-quantity-/);
  assert.match(component, /select-pin-item-/);
  assert.match(component, /Number\.isInteger\(pin\.quantity\)/);
  assert.match(component, /button-delete-pin-/);
});

test("uploads retain protected image limits and apply only after review", () => {
  assert.match(component, /useRequestImageUploadUrl/);
  assert.match(component, /photoContentType\(file\)/);
  assert.match(upload, /10 \* 1024 \* 1024/);
  assert.match(upload, /image\/jpeg.*image\/png.*image\/webp/);
  assert.match(component, /button-apply-pin-totals/);
  assert.match(component, /getGetCountSessionForAccountQueryKey/);
  assert.doesNotMatch(component, /\b(?:openai|anthropic|gemini|poe|tensorflow|onnxruntime)\b/i);
});
