import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { chromium } from 'playwright';
import { clerkSetup, setupClerkTestingToken } from '@clerk/testing/playwright';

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
  assert.ok(
    result.left >= -1 && result.right <= result.viewportWidth + 1 &&
      result.top >= -1 && result.bottom <= result.viewportHeight + 1 &&
      result.receivesPointer && !result.clipped,
    `${label} is not reachable: ${JSON.stringify(result)}`,
  );
}

async function assertFillable(locator, label, value = 'Temporary-only-change-123!') {
  await locator.waitFor({ state: 'visible' });
  assert.ok(await locator.isEnabled(), `${label} is disabled.`);
  await locator.fill(value);
  await locator.fill('');
}

test('real signed-in Clerk profile and security controls work on desktop and mobile', {
  timeout: 300_000,
}, async () => {
  const origin = previewOrigin();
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
  let signedIn = false;
  let deleted = false;
  let testFailure;
  let cleanupFailure;

  try {
    await setupClerkTestingToken({ page });
    await page.goto(`${origin}/sign-up`, { waitUntil: 'domcontentloaded' });

    const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
    const email = `pipeyard-profile-${suffix}+clerk_test@example.com`;
    const password = `Qx${randomUUID()}!9`;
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
    signedIn = true;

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
  } catch (error) {
    testFailure = error;
  } finally {
    if (signedIn) {
      try {
        await page.evaluate(() => window.Clerk.user.delete());
        await page.waitForFunction(() => !window.Clerk?.user?.id, null, { timeout: 30_000 });
        deleted = true;
      } catch (error) {
        cleanupFailure = error;
      }
    }
    await context.close();
    await browser.close();
  }

  if (cleanupFailure) {
    throw new Error(
      'Could not delete the temporary Clerk development test account.',
      { cause: cleanupFailure },
    );
  }
  if (testFailure) throw testFailure;
  assert.ok(deleted, 'The temporary Clerk development test account was not deleted.');
});
