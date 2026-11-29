import assert from 'node:assert/strict';
import { assertDevelopmentSchemaTarget } from '../../../../lib/db/scripts/schema-push-guard.mjs';

// Setup for the existing hosted Clerk *profile* test, not a moderation API
// acceptance test. It seeds only that test's exact generated identity.
export async function approveHostedProfileFixture(page, expectedEmail) {
  assert.match(expectedEmail, /^pipeyard-profile-[a-f0-9]{12}\+clerk_test@example\.com$/);
  // Positively verify the actual runtime DB is workspace-local development;
  // a separate schema credential must never redirect this data fixture.
  assertDevelopmentSchemaTarget({ ...process.env, DATABASE_SCHEMA_PUSH_URL: undefined });
  const identity = await page.evaluate(() => ({
    id: window.Clerk?.user?.id,
    email: window.Clerk?.user?.primaryEmailAddress?.emailAddress,
  }));
  assert.equal(identity.email, expectedEmail);
  assert.match(identity.id, /^user_[a-zA-Z0-9]+$/);
  const status = await page.request.get(new URL('/api/account/status', page.url()).href);
  assert.equal(status.status(), 200);
  assert.equal((await status.json()).status, 'pending', 'A new hosted signup must wait for application approval.');
  const denied = await page.request.get(new URL('/api/yard/sessions', page.url()).href);
  assert.equal(denied.status(), 403, 'The pending hosted account cannot read protected application data.');
  assert.equal((await denied.json()).code, 'account_access_denied');
  const { pool } = await import('../../../../lib/db/src/index.ts');
  const connection = await pool.connect();
  try {
    await connection.query('BEGIN');
    const updated = await connection.query(
      "UPDATE app_accounts SET status='active', version=version+1, updated_at=now() WHERE user_id=$1 AND status='pending' AND version=1 RETURNING version",
      [identity.id],
    );
    assert.equal(updated.rowCount, 1, 'Only the exact new pending profile-test fixture may be admitted.');
    await connection.query(
      `INSERT INTO app_account_actions(target_id,actor_id,action,from_status,to_status,version)
       VALUES ($1,'hosted-profile-test-fixture','test_fixture_admission','pending','active',$2)`,
      [identity.id, updated.rows[0].version],
    );
    await connection.query('COMMIT');
  } catch (error) {
    await connection.query('ROLLBACK'); throw error;
  } finally {
    connection.release();
    await pool.end();
  }
}
