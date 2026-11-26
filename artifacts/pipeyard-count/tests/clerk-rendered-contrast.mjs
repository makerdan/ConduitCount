import assert from 'node:assert/strict';

// Runs against real rendered Clerk text, not source colors or a widget fixture.
// Compose both glyph and background through ancestor backgrounds and group
// opacity, so faded neutral text cannot pass using its unfaded CSS color.
export async function assertClerkTextContrast(widget, label) {
  const measurements = await widget.evaluate(root => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    function color(css) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data].map((v, i) => i === 3 ? v / 255 : v);
    }
    function over(front, back) {
      const alpha = front[3] + back[3] * (1 - front[3]);
      return [0, 1, 2].map(i => alpha
        ? (front[i] * front[3] + back[i] * back[3] * (1 - front[3])) / alpha
        : 0).concat(alpha);
    }
    function luminance(rgba) {
      const linear = rgba.slice(0, 3).map(v => {
        v /= 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
    }
    function measure(element, text, pseudo) {
      const style = getComputedStyle(element, pseudo);
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      for (let node = element; node; node = node.parentElement) {
        const s = getComputedStyle(node);
        if (s.display === 'none' || s.visibility !== 'visible' || Number(s.opacity) === 0) return null;
      }
      let glyph = color(style.color);
      let background = [0, 0, 0, 0];
      if (pseudo) glyph[3] *= Number(style.opacity);
      const unsupported = [];
      for (let node = element; node; node = node.parentElement) {
        const s = getComputedStyle(node);
        // Never quietly report a PASS for a surface we cannot measure faithfully.
        if (s.backgroundImage !== 'none' && (glyph[3] < 1 || background[3] < 1)) {
          unsupported.push(`background-image: ${s.backgroundImage}`);
        }
        if (s.filter !== 'none' || s.mixBlendMode !== 'normal') unsupported.push('filter or blend mode');
        const bg = color(s.backgroundColor);
        glyph = over(glyph, bg);
        background = over(background, bg);
        glyph[3] *= Number(s.opacity);
        background[3] *= Number(s.opacity);
      }
      glyph = over(glyph, [255, 255, 255, 1]);
      background = over(background, [255, 255, 255, 1]);
      const a = luminance(glyph);
      const b = luminance(background);
      return {
        text: text.trim().slice(0, 100),
        classes: typeof element.className === 'string' ? element.className : '',
        ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
        unsupported,
      };
    }
    const result = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent.trim() || node.parentElement.closest('script, style')) continue;
      // Clerk's development-only environment badge is not branded product text
      // and is absent in production; leave that provider-owned warning unchanged.
      if (node.textContent.trim() === 'Development mode' &&
          !node.parentElement.closest('.cl-card')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      // Ignore screen-reader-only text, not normal text outside a short viewport.
      const rect = range.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) continue;
      const measured = measure(node.parentElement, node.textContent);
      if (measured) result.push(measured);
    }
    for (const input of root.querySelectorAll('input:not([type="hidden"]), textarea')) {
      if (!input.value && !input.placeholder) continue;
      const measured = measure(input, input.value || input.placeholder, input.value ? null : '::placeholder');
      if (measured) result.push(measured);
    }
    return result;
  });
  assert.ok(measurements.length > 0, `${label}: no rendered Clerk text was measured`);
  for (const measurement of measurements) {
    assert.deepEqual(measurement.unsupported, [],
      `${label}: cannot measure effective background for ${JSON.stringify(measurement)}`);
    assert.ok(measurement.ratio >= 4.5,
      `${label}: text must reach 4.5:1 contrast: ${JSON.stringify(measurement)}`);
  }
  return measurements;
}
