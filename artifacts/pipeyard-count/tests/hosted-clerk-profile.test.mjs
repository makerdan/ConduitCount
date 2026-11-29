import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { chromium } from 'playwright';
import { clerkSetup, setupClerkTestingToken } from '@clerk/testing/playwright';
import { approveHostedProfileFixture } from './fixtures/approve-hosted-profile-user.mjs';
import {
  assertTestAndCleanupOutcome,
  cleanupClerkTestUserByEmail,
  cleanupSignedInClerkTestUser,
} from './clerk-test-cleanup.mjs';

const viewports = [
  { width: 1280, height: 900, label: 'desktop' },
  { width: 390, height: 844, label: 'mobile' },
];

function previewOrigin() {
  assert.ok(
    process.env.REPLIT_DEV_DOMAIN,
    'Signed-in Clerk profile test requires the managed development preview.',
  );
  assert.ok(
    process.env.VITE_CLERK_PUBLISHABLE_KEY,
    'Signed-in Clerk profile test requires the configured publishable key.',
  );
  assert.ok(
    process.env.CLERK_SECRET_KEY,
    'Signed-in Clerk profile test requires the configured secret key to mint a short-lived Clerk testing token.',
  );
  process.env.CLERK_PUBLISHABLE_KEY ??= process.env.VITE_CLERK_PUBLISHABLE_KEY;
  return `https://${process.env.REPLIT_DEV_DOMAIN}`;
}

async function assertReachable(page, locator, label) {
  await locator.waitFor({ state: 'visible' });
  await locator.scrollIntoViewIfNeeded();
  await locator.evaluate(element => {
    const toolbar = document.querySelector('.shell-toolbar');
    if (!toolbar) return;
    const safeTop = toolbar.getBoundingClientRect().bottom + 8;
    let rect = element.getBoundingClientRect();
    let remaining = Math.max(0, safeTop - rect.top);
    for (let parent = element.parentElement; parent && remaining > 0; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      if (/(auto|scroll)/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight) {
        const adjustment = Math.min(remaining, parent.scrollTop);
        if (adjustment > 0) {
          parent.scrollTop -= adjustment;
          rect = element.getBoundingClientRect();
          remaining = Math.max(0, safeTop - rect.top);
        }
      }
    }
    if (remaining > 0) window.scrollBy(0, -remaining);
  });
  // Clerk's mobile profile navigation animates between the menu and its pages.
  // Check the final position rather than sampling the control mid-transition.
  await locator.evaluate(async element => {
    const deadline = performance.now() + 1200;
    let stableSince = 0;
    let previousRect;
    while (performance.now() < deadline) {
      const rect = element.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const hit = document.elementFromPoint(centerX, centerY);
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
      const reachable = rect.left >= -1 && rect.right <= innerWidth + 1 &&
        rect.top >= -1 && rect.bottom <= innerHeight + 1 &&
        Boolean(hit && (element === hit || element.contains(hit))) && !clipped;
      const currentRect = [rect.left, rect.top, rect.right, rect.bottom];
      const now = performance.now();
      const stable = previousRect &&
        currentRect.every((value, index) => Math.abs(value - previousRect[index]) < 0.5);
      if (reachable && stable) {
        stableSince ||= now;
        if (now - stableSince >= 100) return;
      } else {
        stableSince = 0;
      }
      previousRect = currentRect;
      await new Promise(requestAnimationFrame);
    }
  });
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
      hitTag: hit?.tagName,
      hitClass: typeof hit?.className === 'string' ? hit.className : '',
    };
  });
  const reachable = result.left >= -1 && result.right <= result.viewportWidth + 1 &&
    result.top >= -1 && result.bottom <= result.viewportHeight + 1 &&
    result.receivesPointer && !result.clipped;
  if (!reachable) {
    result.ancestors = await locator.evaluate(element => {
      const ancestors = [];
      for (let current = element, depth = 0; current && depth < 7;
        current = current.parentElement, depth += 1) {
        const rect = current.getBoundingClientRect();
        const style = getComputedStyle(current);
        ancestors.push({
          tag: current.tagName,
          className: typeof current.className === 'string' ? current.className : '',
          left: rect.left,
          right: rect.right,
          width: rect.width,
          display: style.display,
          position: style.position,
          transform: style.transform,
          overflowX: style.overflowX,
          overflowY: style.overflowY,
        });
      }
      return ancestors;
    });
  }
  assert.ok(reachable, `${label} is not reachable: ${JSON.stringify(result)}`);
}

async function assertFillable(locator, label, value = 'Temporary-only-change-123!') {
  await locator.waitFor({ state: 'visible' });
  assert.ok(await locator.isEnabled(), `${label} is disabled.`);
  await locator.fill(value);
  await locator.fill('');
}

test('real signed-in Clerk profile and security controls work on desktop and mobile', {
  timeout: 300_000,
}, async t => {
  const origin = previewOrigin();
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
  const email = `pipeyard-profile-${suffix}+clerk_test@example.com`;
  const password = `Qx${randomUUID()}!9`;
  await clerkSetup();
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
    (existsSync('/repl/tools/bin/chromium') ? '/repl/tools/bin/chromium' : undefined);
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox'],
  });
  const context = await browser.newContext({ viewport: viewports[0] });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  let deleted = false;
  let testFailure;
  let cleanupFailure;

  try {
    await setupClerkTestingToken({ page });
    await page.goto(`${origin}/sign-up`, { waitUntil: 'domcontentloaded' });

    for (const [name, value] of [
      ['firstName', 'Pipeyard'],
      ['lastName', 'Test'],
      ['username', `pipeyard${suffix}`],
    ]) {
      const field = page.locator(`input[name="${name}"]`);
      if (await field.isVisible().catch(() => false)) await field.fill(value);
    }
    await page.locator('input[name="emailAddress"]').fill(email);
    await page.locator('input[name="password"]').fill(password);
    const legalAcceptance = page.locator('input[name="legalAccepted"]');
    if (await legalAcceptance.isVisible().catch(() => false)) await legalAcceptance.check();

    const verificationPrepared = page.waitForResponse(
      response => response.url().includes('prepare_verification') && response.status() === 200,
    );
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await verificationPrepared;
    await page.getByRole('textbox', { name: 'Enter verification code' }).pressSequentially('424242');
    await page.waitForFunction(() => Boolean(window.Clerk?.user?.id));

    // Approval is now required before this pre-existing profile/security suite
    // can exercise the approved-user portal. The lifecycle API itself is
    // covered against isolated identities/database in account-lifecycle.test.ts.
    await approveHostedProfileFixture(page, email);

    const portalResponse = page.waitForResponse(response =>
      new URL(response.url()).pathname === '/api/yard/sessions' &&
      response.request().method() === 'GET');
    await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('nav-sessions').waitFor({ state: 'visible' });
    assert.equal(new URL(page.url()).pathname, '/sessions',
      'Signed-in landing must open the user portal.');
    const sessionsResponse = await portalResponse;
    assert.equal(sessionsResponse.status(), 200, 'The portal must load authenticated sessions.');
    const requestHeaders = await sessionsResponse.request().allHeaders();
    assert.equal(Boolean(requestHeaders.authorization), false,
      'Web API requests must not use explicit bearer authorization.');
    const cookieNames = (requestHeaders.cookie ?? '').split(';').map(cookie => cookie.trim().split('=')[0]);
    const storedCookieNames = (await context.cookies(`${origin}/api/yard/sessions`)).map(cookie => cookie.name);
    assert.ok(storedCookieNames.some(name => /^__session(?:_|$)/.test(name)),
      'The signed-in browser must have a Clerk session cookie applicable to the API.');
    t.diagnostic(cookieNames.some(name => /^__session(?:_|$)/.test(name))
      ? 'Preview cookie transport: passed — authenticated GET carried a session cookie and no authorization header.'
      : 'Preview cookie transport: not verified on the wire — authenticated GET succeeded without an authorization header and an applicable session cookie exists, but browser instrumentation did not expose its Cookie header.');

    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await page.goto(`${origin}/settings`, { waitUntil: 'domcontentloaded' });
      // The Replit-only Vite banner covers the top 45px and is not product UI.
      await page.addStyleTag({ content: '#replit-dev-banner { display: none !important; }' });
      const profile = page.locator('.cl-userProfile-root');
      await profile.waitFor({ state: 'visible' });

      if (viewport.label === 'mobile') {
        const openMenu = profile.getByRole('button', { name: 'Open menu', exact: true });
        await assertReachable(page, openMenu, `${viewport.label} profile navigation menu`);
        await openMenu.click();
        await profile.getByRole('button', { name: 'Account', exact: true }).click();
      }
      const profileNavigation = profile.getByRole('button', { name: 'Profile', exact: true });
      await assertReachable(page, profileNavigation, `${viewport.label} profile navigation`);
      await profileNavigation.click();
      const updateProfile = profile.getByRole('button', { name: 'Update profile', exact: true });
      await assertReachable(page, updateProfile, `${viewport.label} profile edit action`);
      await updateProfile.click();
      await profile.getByRole('button', { name: 'Save', exact: true }).waitFor({ state: 'visible' });
      await profile.getByRole('button', { name: 'Cancel', exact: true }).click();

      const addEmail = profile.getByRole('button', { name: 'Add email address', exact: true });
      await assertReachable(page, addEmail, `${viewport.label} add-email action`);
      await addEmail.click();
      const newEmail = profile.locator('input[name="emailAddress"]');
      await assertFillable(newEmail, `${viewport.label} email-address field`, 'temporary@example.invalid');
      await profile.getByRole('button', { name: 'Cancel', exact: true }).click();

      if (viewport.label === 'mobile') {
        await profile.getByRole('button', { name: 'Open menu', exact: true }).click();
        await profile.getByRole('button', { name: 'Account', exact: true }).click();
      }
      const securityNavigation = profile.getByRole('button', { name: 'Security', exact: true });
      await assertReachable(page, securityNavigation, `${viewport.label} security navigation`);
      await securityNavigation.click();
      const updatePassword = profile.getByRole('button', { name: 'Update password', exact: true });
      await assertReachable(page, updatePassword, `${viewport.label} password security action`);
      await updatePassword.click();
      await assertFillable(profile.getByLabel('New password', { exact: true }),
        `${viewport.label} new-password field`);
      await assertFillable(profile.getByLabel('Confirm password', { exact: true }),
        `${viewport.label} confirm-password field`);
      await profile.getByRole('button', { name: 'Cancel', exact: true }).click();
      const deleteAccount = profile.getByRole('button', { name: 'Delete account', exact: true });
      await assertReachable(page, deleteAccount, `${viewport.label} account-deletion action`);
      await deleteAccount.click();
      const cancelDeletion = profile.getByRole('button', { name: 'Cancel', exact: true });
      await cancelDeletion.waitFor({ state: 'visible' });
      await cancelDeletion.click();

      const dimensions = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        document: document.documentElement.scrollWidth,
      }));
      assert.ok(dimensions.document <= dimensions.viewport,
        `The real Clerk profile overflows on ${viewport.label}: ${JSON.stringify(dimensions)}`);
    }

    await page.setViewportSize(viewports[0]);
    await page.getByTestId('button-sign-out').click();
    await page.getByTestId('link-sign-in').waitFor({ state: 'visible' });
    assert.equal(new URL(page.url()).pathname, '/', 'Sign-out must return to the public landing.');
    assert.equal(await page.evaluate(() => Boolean(window.Clerk?.user)), false);

    await page.getByTestId('link-sign-in').click();
    await page.locator('input[name="identifier"]').fill(email);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.waitForFunction(() => Boolean(window.Clerk?.user?.id));
    await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('nav-sessions').waitFor({ state: 'visible' });
    assert.equal(new URL(page.url()).pathname, '/sessions');
  } catch (error) {
    testFailure = error;
  } finally {
    try {
      const userId = await page.evaluate(() => window.Clerk?.user?.id ?? null).catch(() => null);
      if (userId) {
        await cleanupSignedInClerkTestUser(page, userId);
      } else {
        await cleanupClerkTestUserByEmail({ email });
      }
      deleted = true;
    } catch (error) {
      cleanupFailure = error;
    }
    await context.close();
    await browser.close();
  }

  assertTestAndCleanupOutcome({ testFailure, cleanupFailure, deleted });
});

test('pre-sign-in cleanup deletes only the exact marked development test identity', async () => {
  const email = 'pipeyard-profile-012345abcdef+clerk_test@example.com';
  const unrelatedEmail = 'unrelated@example.com';
  const requests = [];
  let lookupCount = 0;
  let accountCreated = false;
  let testFailure;
  let cleanupFailure;
  let deleted = false;
  const fetchImpl = async (url, options) => {
    const parsedUrl = new URL(url);
    requests.push({ url: parsedUrl, options });
    if (options.method === 'DELETE') {
      return {
        ok: true,
        async json() {
          return { id: 'user_test_target', deleted: true };
        },
      };
    }

    lookupCount += 1;
    return {
      ok: true,
      async json() {
        return lookupCount === 1
          ? [
              { id: 'user_test_unrelated', email_addresses: [{ email_address: unrelatedEmail }] },
              { id: 'user_test_target', email_addresses: [{ email_address: email }] },
            ]
          : [];
      },
    };
  };

  try {
    accountCreated = true;
    throw new Error('Verification failed after the temporary account was created.');
  } catch (error) {
    testFailure = error;
  } finally {
    try {
      deleted = await cleanupClerkTestUserByEmail({
        email,
        publishableKey: 'pk_test_cleanup',
        secretKey: 'sk_test_cleanup',
        fetchImpl,
      });
    } catch (error) {
      cleanupFailure = error;
    }
  }

  assert.equal(accountCreated, true);
  assert.equal(deleted, true);
  assert.equal(requests[0].url.searchParams.get('email_address[]'), email);
  assert.equal(requests[1].options.method, 'DELETE');
  assert.equal(requests[1].url.pathname, '/v1/users/user_test_target');
  assert.equal(requests.length, 2);
  assert.equal(requests.some(request => request.url.pathname.endsWith('user_test_unrelated')), false);
  assert.throws(
    () => assertTestAndCleanupOutcome({ testFailure, cleanupFailure, deleted }),
    error => error === testFailure,
  );
});

test('pre-sign-in cleanup is a no-op when lookup returns only unrelated identities', async () => {
  const email = 'pipeyard-profile-012345abcdef+clerk_test@example.com';
  const requests = [];
  const deleted = await cleanupClerkTestUserByEmail({
    email,
    publishableKey: 'pk_test_cleanup',
    secretKey: 'sk_test_cleanup',
    fetchImpl: async (url, options) => {
      requests.push({ url: new URL(url), options });
      return {
        ok: true,
        async json() {
          return [{ id: 'user_test_unrelated', email_addresses: [{ email_address: 'other@example.com' }] }];
        },
      };
    },
  });

  assert.equal(deleted, false);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].options.method, undefined);
});

test('pre-sign-in cleanup rejects ambiguous lookup responses without deleting an identity', async () => {
  const email = 'pipeyard-profile-012345abcdef+clerk_test@example.com';
  const secretKey = 'sk_test_do-not-print-this-value';
  const cases = [
    {
      name: 'malformed user list',
      response: { users: [], secretKey },
      expectedMessage: 'invalid user list',
    },
    {
      name: 'multiple exact email matches',
      response: [
        { id: 'user_test_first', email_addresses: [{ email_address: email }] },
        { id: 'user_test_second', email_addresses: [{ email_address: email }] },
      ],
      expectedMessage: 'multiple exact test-identity matches',
    },
  ];

  for (const testCase of cases) {
    const requests = [];
    await assert.rejects(
      cleanupClerkTestUserByEmail({
        email,
        publishableKey: 'pk_test_cleanup',
        secretKey,
        fetchImpl: async (url, options) => {
          requests.push({ url: new URL(url), options });
          return {
            ok: true,
            async json() {
              return testCase.response;
            },
          };
        },
      }),
      error => error.message.includes(testCase.expectedMessage) &&
        !error.message.includes(secretKey),
      testCase.name,
    );

    assert.equal(requests.length, 1, `${testCase.name}: should only make the lookup request`);
    assert.equal(requests[0].options.method, undefined, `${testCase.name}: must not send DELETE`);
  }
});

test('unsafe cleanup configuration and identities are rejected before any request', async () => {
  let requestCount = 0;
  const fetchImpl = async () => {
    requestCount += 1;
    throw new Error('Unexpected request.');
  };
  await assert.rejects(
    cleanupClerkTestUserByEmail({
      email: 'pipeyard-profile-012345abcdef+clerk_test@example.com',
      publishableKey: 'pk_live_not-for-cleanup',
      secretKey: 'sk_test_cleanup',
      fetchImpl,
    }),
    /requires Clerk development keys/,
  );
  await assert.rejects(
    cleanupClerkTestUserByEmail({
      email: 'someone@example.com',
      publishableKey: 'pk_test_cleanup',
      secretKey: 'sk_test_cleanup',
      fetchImpl,
    }),
    /Refusing to clean up/,
  );
  assert.equal(requestCount, 0);
});

test('cleanup request errors fail without exposing the Clerk secret key', async () => {
  const secretKey = 'sk_test_do-not-print-this-value';
  await assert.rejects(
    cleanupClerkTestUserByEmail({
      email: 'pipeyard-profile-012345abcdef+clerk_test@example.com',
      publishableKey: 'pk_test_cleanup',
      secretKey,
      fetchImpl: async () => {
        throw new Error(`Request failed while using ${secretKey}`);
      },
    }),
    error => error.message.includes('cleanup request failed') &&
      !error.message.includes(secretKey),
  );
});

test('cleanup failure is surfaced without dropping the original test failure', () => {
  const testFailure = new Error('Verification did not complete.');
  const cleanupFailure = new Error('Could not delete the temporary Clerk development test account.');

  assert.throws(
    () => assertTestAndCleanupOutcome({ testFailure, cleanupFailure, deleted: false }),
    error => error instanceof AggregateError &&
      error.message.includes('temporary-account cleanup also failed') &&
      error.errors[0] === testFailure &&
      error.errors[1] === cleanupFailure,
  );
});
