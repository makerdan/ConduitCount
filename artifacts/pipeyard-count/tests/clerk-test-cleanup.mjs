const TEST_EMAIL_PATTERN =
  /^pipeyard-profile-([a-f0-9]{12})\+clerk_test@example\.com$/;
const CLERK_API_ORIGIN = 'https://api.clerk.com/v1';

function assertDevelopmentKeys(publishableKey, secretKey) {
  if (!publishableKey?.startsWith('pk_test_') || !secretKey?.startsWith('sk_test_')) {
    throw new Error('Clerk test-account cleanup requires Clerk development keys.');
  }
}

function assertTemporaryTestEmail(email) {
  if (typeof email !== 'string' || !TEST_EMAIL_PATTERN.test(email)) {
    throw new Error('Refusing to clean up an identity outside the generated Clerk test-account format.');
  }
}

async function clerkRequest(fetchImpl, secretKey, path, init) {
  let response;
  try {
    response = await fetchImpl(`${CLERK_API_ORIGIN}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${secretKey}`,
        ...init?.headers,
      },
    });
  } catch {
    throw new Error('Clerk development account cleanup request failed.');
  }

  if (!response.ok) {
    throw new Error(`Clerk development account cleanup request failed (HTTP ${response.status}).`);
  }

  try {
    return await response.json();
  } catch {
    throw new Error('Clerk development account cleanup returned an invalid response.');
  }
}

export async function cleanupClerkTestUserByEmail({
  email,
  publishableKey = process.env.VITE_CLERK_PUBLISHABLE_KEY,
  secretKey = process.env.CLERK_SECRET_KEY,
  fetchImpl = fetch,
}) {
  assertTemporaryTestEmail(email);
  assertDevelopmentKeys(publishableKey, secretKey);

  const query = new URLSearchParams({ 'email_address[]': email, limit: '2' });
  const users = await clerkRequest(fetchImpl, secretKey, `/users?${query}`);
  if (!Array.isArray(users)) {
    throw new Error('Clerk development account cleanup returned an invalid user list.');
  }

  const exactMatches = users.filter(user =>
    user?.email_addresses?.some(address => address?.email_address === email),
  );
  if (exactMatches.length > 1) {
    throw new Error('Clerk development account cleanup found multiple exact test-identity matches.');
  }
  if (exactMatches.length === 0) return false;

  const [user] = exactMatches;
  if (typeof user.id !== 'string' || !user.id) {
    throw new Error('Clerk development account cleanup found a test identity without a user ID.');
  }

  const deletedUser = await clerkRequest(
    fetchImpl,
    secretKey,
    `/users/${encodeURIComponent(user.id)}`,
    { method: 'DELETE' },
  );
  if (deletedUser?.id !== user.id || deletedUser?.deleted !== true) {
    throw new Error('Clerk did not confirm deletion of the temporary development test account.');
  }
  return true;
}

export async function cleanupSignedInClerkTestUser(page, userId) {
  try {
    await page.evaluate(async expectedUserId => {
      if (window.Clerk?.user?.id !== expectedUserId) {
        throw new Error('The active Clerk user changed before cleanup.');
      }
      await window.Clerk.user.delete();
    }, userId);
    await page.waitForFunction(
      expectedUserId => window.Clerk?.user?.id !== expectedUserId,
      userId,
      { timeout: 30_000 },
    );
  } catch {
    throw new Error('Could not delete the signed-in temporary Clerk development test account.');
  }
}

export function assertTestAndCleanupOutcome({ testFailure, cleanupFailure, deleted }) {
  if (cleanupFailure && testFailure) {
    throw new AggregateError(
      [testFailure, cleanupFailure],
      'The Clerk profile test failed and temporary-account cleanup also failed.',
    );
  }
  if (cleanupFailure) throw cleanupFailure;
  if (testFailure) throw testFailure;
  if (!deleted) {
    throw new Error('The temporary Clerk development test account was not deleted.');
  }
}
