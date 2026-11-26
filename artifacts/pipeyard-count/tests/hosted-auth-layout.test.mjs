import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { chromium } from 'playwright';
import { assertClerkTextContrast } from './clerk-rendered-contrast.mjs';

const widths = [320, 360, 390];
const heights = [320, 480];
const viewports = [
  ...widths.flatMap(width => heights.map(height => ({ width, height, isMobile: true }))),
  { width: 1280, height: 900, isMobile: false },
];
const authRoutes = [
  { path: '/sign-in', oppositePath: '/sign-up', oppositeLabel: 'Sign up' },
  { path: '/sign-up', oppositePath: '/sign-in', oppositeLabel: 'Sign in' },
];

function previewOrigin() {
  assert.ok(
    process.env.REPLIT_DEV_DOMAIN,
    'Real Clerk layout requires the managed Pipeyard development preview (REPLIT_DEV_DOMAIN is unavailable).',
  );
  assert.ok(
    process.env.VITE_CLERK_PUBLISHABLE_KEY,
    'Real Clerk layout requires the configured Clerk publishable key (VITE_CLERK_PUBLISHABLE_KEY is unavailable).',
  );
  const origin = new URL(`https://${process.env.REPLIT_DEV_DOMAIN}`).origin;
  assert.match(new URL(origin).hostname, /\.replit\.dev$/i,
    'Real Clerk layout must use the managed Replit development preview, not a local fixture or unrelated host.');
  return origin;
}

async function assertNoHorizontalOverflow(page) {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  assert.ok(
    dimensions.document <= dimensions.viewport && dimensions.body <= dimensions.viewport,
    `${page.url()}: horizontal overflow ${JSON.stringify(dimensions)}`,
  );
}

async function assertReachable(page, locator, label) {
  await locator.waitFor({ state: 'visible' });
  await locator.scrollIntoViewIfNeeded();
  const result = await locator.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
    let clipped = false;
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      if (/(auto|scroll|hidden|clip)/.test(`${style.overflowY} ${style.overflowX}`)) {
        const bounds = parent.getBoundingClientRect();
        if (rect.bottom > bounds.bottom + 1 || rect.top < bounds.top - 1 ||
            rect.left < bounds.left - 1 || rect.right > bounds.right + 1) {
          clipped = true;
        }
      }
    }
    return {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      viewportWidth: innerWidth,
      viewportHeight: innerHeight,
      receivesPointer: Boolean(hit && (element === hit || element.contains(hit))),
      clipped,
    };
  });
  assert.ok(
    result.left >= -1 && result.right <= result.viewportWidth + 1 &&
      result.top >= -1 && result.bottom <= result.viewportHeight + 1 &&
      result.receivesPointer && !result.clipped,
    `${label} is not scroll-reachable: ${JSON.stringify(result)}`,
  );
  await assertNoHorizontalOverflow(page);
}

test('real public Clerk sign-in and sign-up controls are reachable and readable on phones and desktop', {
  timeout: 300_000,
}, async t => {
  const origin = previewOrigin();
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
    (existsSync('/repl/tools/bin/chromium') ? '/repl/tools/bin/chromium' : undefined);
  let browser;

  try {
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ['--no-sandbox'],
    });
  } catch (error) {
    assert.fail(`Real Clerk layout requires a working Playwright Chromium browser: ${error.message}`);
  }

  try {
    for (const { width, height, isMobile } of viewports) {
        for (const route of authRoutes) {
          await t.test(`${route.path} at ${width}×${height}`, { timeout: 45_000 }, async () => {
            const context = await browser.newContext({
              viewport: { width, height },
               isMobile,
               hasTouch: isMobile,
            });
            const page = await context.newPage();
            page.setDefaultTimeout(25_000);
            try {
              const response = await page.goto(`${origin}${route.path}`, {
                waitUntil: 'domcontentloaded',
                timeout: 45_000,
              });
              assert.ok(response && response.status() < 400,
                `Managed preview returned ${response?.status() ?? 'no response'} for ${route.path}.`);
              assert.equal(new URL(page.url()).pathname, route.path,
                `Managed preview did not stay on the public ${route.path} route.`);

              const widget = page.locator('.cl-rootBox');
              await widget.waitFor({ state: 'visible' });
              await page.locator('.cl-socialButtonsBlockButton').first().waitFor({ state: 'visible' });
              await page.locator('.cl-formButtonPrimary').first().waitFor({ state: 'visible' });
              await page.locator('.cl-footerActionLink').first().waitFor({ state: 'visible' });
               await assertClerkTextContrast(widget, `${route.path} ${width}×${height} initial text`);

              const providers = widget.locator('.cl-socialButtonsBlockButton');
              assert.ok(await providers.count() > 0,
                'The real Clerk widget has no provider choices; verify managed provider setup.');
              for (let index = 0; index < await providers.count(); index++) {
                await assertReachable(page, providers.nth(index), `Provider choice ${index + 1}`);
              }

              const fields = widget.locator('input:not([type="hidden"])');
              const visibleFields = [];
              for (let index = 0; index < await fields.count(); index++) {
                const field = fields.nth(index);
                const rendered = await field.evaluate(element => {
                  const rect = element.getBoundingClientRect();
                  for (let parent = element; parent; parent = parent.parentElement) {
                    const style = getComputedStyle(parent);
                    if (style.display === 'none' || style.visibility === 'hidden' ||
                        Number.parseFloat(style.opacity) === 0) return false;
                  }
                  return rect.width > 0 && rect.height > 0;
                });
                if (rendered) visibleFields.push(field);
              }
              assert.ok(visibleFields.length > 0,
                'The real Clerk widget has no visible sign-in/sign-up fields.');
              for (let index = 0; index < visibleFields.length; index++) {
                await assertReachable(page, visibleFields[index], `Form field ${index + 1}`);
              }

              const primaryActions = widget.locator('.cl-formButtonPrimary');
              assert.ok(await primaryActions.count() > 0,
                'The real Clerk widget has no continue/submit control.');
              for (let index = 0; index < await primaryActions.count(); index++) {
                await assertReachable(page, primaryActions.nth(index), `Continue/submit control ${index + 1}`);
              }

              const routeLinks = widget.locator('.cl-footerActionLink');
              const matchingRouteLinks = routeLinks.filter({ hasText: route.oppositeLabel });
              assert.ok(await matchingRouteLinks.count() > 0,
                `The real Clerk widget has no "${route.oppositeLabel}" route link.`);
              const routeLink = matchingRouteLinks.first();
              const href = await routeLink.getAttribute('href');
              assert.ok(href && new URL(href, origin).pathname.endsWith(route.oppositePath),
                `The "${route.oppositeLabel}" link does not target ${route.oppositePath}: ${href}`);
              await assertReachable(page, routeLink, `${route.oppositeLabel} route link`);
               // Real helper/validation text, without changing provider settings
               // or submitting a new account. Password guidance is interactive.
               const password = widget.locator('input[name="password"]');
               if (await password.isVisible()) {
                 await password.fill('x');
                 await password.blur();
                 await assertClerkTextContrast(widget, `${route.path} ${width}×${height} password guidance`);
               }
            } finally {
              await context.close();
            }
          });
        }
    }
  } finally {
    await browser?.close();
  }
});

test('real Clerk keeps personal settings behind the signed-out flow', {
  timeout: 120_000,
}, async () => {
  const origin = previewOrigin();
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
    (existsSync('/repl/tools/bin/chromium') ? '/repl/tools/bin/chromium' : undefined);
  let browser;

  try {
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ['--no-sandbox'],
    });
  } catch (error) {
    assert.fail(`Real Clerk auth gate requires a working Playwright Chromium browser: ${error.message}`);
  }

  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      const response = await page.goto(`${origin}/settings`, {
        waitUntil: 'domcontentloaded',
        timeout: 45_000,
      });
      assert.ok(response && response.status() < 400,
        `Managed preview returned ${response?.status() ?? 'no response'} for /settings.`);
      await page.getByTestId('link-sign-in').waitFor({ state: 'visible' });
      assert.equal(new URL(page.url()).pathname, '/',
        'A signed-out visitor must be returned to the public sign-in entry point.');
      assert.equal(await page.getByTestId('clerk-user-profile').count(), 0,
        'Signed-out visitors must not see account or security controls.');
       const protectedResponse = await context.request.get(`${origin}/api/yard/sessions`);
       assert.equal(protectedResponse.status(), 401,
         'The protected API must reject signed-out requests.');
    } finally {
      await context.close();
    }
  } finally {
    await browser?.close();
  }
});
