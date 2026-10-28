import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { fork } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import test, { after } from 'node:test';

after(async () => {
  const { pool } = await import('@workspace/db');
  await pool.end();
});

// Actual Express/Clerk handler and PostgreSQL persistence boundary. All rows are
// uniquely scoped disposable fixtures, never existing account/catalog records.
test('authenticated Yard names persist without changing tenancy or inventory', { timeout: 60000 }, async t => {
  const [{ default: express }, { default: router }, { pool }] = await Promise.all([
    import('express'), import('../src/routes/pipeyard.ts'), import('@workspace/db'),
  ]);
  const prefix = `yard-names-${randomUUID()}`;
  const actors = Object.fromEntries(['owner', 'admin', 'member', 'outsider'].map(role => [role, `${prefix}-${role}`]));
  const workspaceId = randomUUID(), itemId = randomUUID(), sessionId = randomUUID();
  let actor = actors.owner;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.auth = Object.assign(() => ({ userId: actor, tokenType: 'session_token' }),
      { [Symbol.for('@clerk/express.auth')]: true });
    req.log = { error() {} };
    next();
  });
  app.use('/api', router);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const request = async (path, method = 'GET', body) => {
    const result = await fetch(`http://127.0.0.1:${server.address().port}/api/yard${path}`, {
      method, headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10000),
    });
    return { status: result.status, body: await result.json() };
  };
  const snapshot = async () => {
    const rows = await Promise.all([
      pool.query('SELECT * FROM yard_workspace_members WHERE workspace_id=$1 ORDER BY user_id', [workspaceId]),
      pool.query('SELECT * FROM yard_items WHERE id=$1', [itemId]),
      pool.query('SELECT * FROM yard_count_sessions WHERE id=$1', [sessionId]),
      pool.query('SELECT * FROM yard_count_lines WHERE session_id=$1', [sessionId]),
    ]);
    return rows.map(result => result.rows);
  };
  try {
    await pool.query('INSERT INTO yard_workspaces(id,name) VALUES($1,$2)', [workspaceId, 'Original workspace name']);
    for (const role of ['owner', 'admin', 'member']) {
      await pool.query('INSERT INTO yard_workspace_members(workspace_id,user_id,role) VALUES($1,$2,$3)', [workspaceId, actors[role], role]);
    }
    await pool.query(`INSERT INTO yard_items(id,user_id,workspace_id,vendor,sku,description,unit_length)
      VALUES($1,$2,$3,'Fixture','FIXTURE','Pipe',20)`, [itemId, actors.owner, workspaceId]);
    await pool.query(`INSERT INTO yard_count_sessions(id,user_id,workspace_id,title,count_date)
      VALUES($1,$2,$3,'Saved history','2026-01-01')`, [sessionId, actors.owner, workspaceId]);
    await pool.query(`INSERT INTO yard_count_lines(session_id,item_id,primary_singles) VALUES($1,$2,7)`, [sessionId, itemId]);
    const before = await snapshot();

    await t.test('owner/admin rename the real shared name for all members; user wording is preserved', async () => {
      for (const role of ['owner', 'admin']) {
        actor = actors[role];
        const name = `Renamed workspace by ${role}`;
        assert.deepEqual(await request(`/workspaces/${workspaceId}`, 'PATCH', { name: `  ${name}  ` }),
          { status: 200, body: { name } });
        actor = actors.member;
        const listed = await request('/workspaces');
        assert.equal(listed.body.find(row => row.id === workspaceId).name, name);
      }
      assert.deepEqual(await snapshot(), before, 'catalog, counts, history and memberships are byte-for-byte unchanged');
    });

    await t.test('member/nonmember/unauthenticated cannot rename; malformed IDs and inputs fail explicitly', async () => {
      for (const [who, status] of [['member', 403], ['outsider', 404], [null, 401]]) {
        actor = who ? actors[who] : null;
        const response = await request(`/workspaces/${workspaceId}`, 'PATCH', { name: 'Unauthorized rename' });
        assert.equal(response.status, status);
        assert.doesNotMatch(response.body.error, /\bworkspace\b/i);
      }
      actor = actors.owner;
      assert.equal((await request('/workspaces/not-a-uuid', 'PATCH', { name: 'No' })).status, 404);
      for (const name of ['', ' \n ', 'x'.repeat(121), null, 12]) {
        for (const path of [`/workspaces/${workspaceId}`, '/personal-name']) {
          const result = await request(path, path === '/personal-name' ? 'PUT' : 'PATCH', { name });
          assert.equal(result.status, 400);
          assert.match(result.body.error, /Yard name/);
        }
      }
      assert.equal((await pool.query('SELECT name FROM yard_workspaces WHERE id=$1', [workspaceId])).rows[0].name, 'Renamed workspace by admin');
      assert.deepEqual(await snapshot(), before);
    });

    await t.test('personal preference is authenticated user scoped, not an alias or tenancy change', async () => {
      actor = actors.owner;
      assert.deepEqual(await request('/personal-name'), { status: 200, body: { name: 'Company Yard' } });
      assert.deepEqual(await request('/personal-name', 'PUT', { name: '  My workspace Yard  ', userId: actors.outsider }),
        { status: 200, body: { name: 'My workspace Yard' } });
      assert.equal((await request('/personal-name')).body.name, 'My workspace Yard');
      actor = actors.outsider;
      assert.equal((await request('/personal-name')).body.name, 'Company Yard');
      const maxName = 'x'.repeat(120);
      assert.equal((await request('/personal-name', 'PUT', { name: maxName })).status, 200);
      assert.equal((await request('/personal-name')).body.name, maxName);
      actor = actors.owner;
      assert.equal((await request('/personal-name')).body.name, 'My workspace Yard');

      actor = actors.outsider;
      assert.deepEqual(await request('/personal-name', 'PUT', { name: 'Outsider Yard' }),
        { status: 200, body: { name: 'Outsider Yard' } });
      actor = actors.owner;

      assert.equal((await request(`/workspaces/${workspaceId}`, 'PATCH', { name: maxName })).status, 200);
      actor = null;
      assert.equal((await request('/personal-name')).status, 401);
      assert.equal((await request('/personal-name', 'PUT', { name: 'No' })).status, 401);
      assert.deepEqual(await snapshot(), before);
    });
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await pool.query('DELETE FROM yard_workspaces WHERE id=$1', [workspaceId]);
    await pool.query('DELETE FROM yard_personal_preferences WHERE user_id = ANY($1::text[])', [Object.values(actors)]);
  }
});

function waitForMessage(child, type) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error(`Timed out waiting for ${type}`)), 10000);
    const onMessage = message => {
      if (message.type === type) finish(null, message);
    };
    const onExit = (code, signal) => finish(new Error(`Fixture exited: ${code ?? signal}`));
    function finish(error, message) {
      clearTimeout(timer);
      child.off('message', onMessage);
      child.off('exit', onExit);
      child.off('error', finish);
      if (error) reject(error);
      else resolve(message);
    }
    child.on('message', onMessage);
    child.once('exit', onExit);
    child.once('error', finish);
  });
}

async function startNameServer(t, applicationName) {
  const env = { ...process.env, PGAPPNAME: applicationName };
  delete env.NODE_TEST_CONTEXT;
  const child = fork(new URL('./fixtures/personalNameServer.mjs', import.meta.url), [], {
    execArgv: ['--import', 'tsx'], env, stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  let stderr = '';
  child.stderr.on('data', data => { stderr = (stderr + data).slice(-4000); });
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    const killTimer = setTimeout(() => child.kill('SIGKILL'), 3000);
    try {
      if (child.connected) child.send({ type: 'stop' });
      else child.kill('SIGTERM');
      await exited;
    } finally {
      clearTimeout(killTimer);
    }
  });
  let ready;
  try {
    ready = await waitForMessage(child, 'ready');
  } catch (error) {
    throw new Error(`${error.message}\n${stderr}`);
  }
  return {
    child,
    async arm(type, name) {
      const armed = waitForMessage(child, 'armed');
      child.send({ type, name });
      await armed;
    },
    async request(userId, name) {
      const response = await fetch(`http://127.0.0.1:${ready.port}/api/yard/personal-name`, {
        method: name === undefined ? 'GET' : 'PUT',
        headers: { 'content-type': 'application/json', 'x-test-user': userId },
        ...(name === undefined ? {} : { body: JSON.stringify({ name }) }),
        signal: AbortSignal.timeout(20000),
      });
      return { status: response.status, body: await response.json() };
    },
  };
}

test('personal Yard saves are ordered across independent API processes', { timeout: 60000 }, async t => {
  const { pool } = await import('@workspace/db');
  const prefix = `yard-order-${randomUUID()}`;
  const owner = `${prefix}-owner`, other = `${prefix}-other`;
  const first = await startNameServer(t, `${prefix}-first`);
  const second = await startNameServer(t, `${prefix}-second`);
  assert.notEqual(first.child.pid, second.child.pid);
  t.after(async () => {
    await pool.query('DELETE FROM yard_personal_preferences WHERE user_id = ANY($1::text[])', [[owner, other]]);
  });

  for (const initialName of [null, 'Previously saved Yard']) {
    await t.test(initialName ? 'existing preference' : 'first-ever preference', async () => {
      await pool.query('DELETE FROM yard_personal_preferences WHERE user_id=$1', [owner]);
      if (initialName) {
        // The name lock must not overwrite this separately stored setting.
        await pool.query(`INSERT INTO yard_personal_preferences(user_id,name,default_count_method)
          VALUES($1,$2,'bundles')`, [owner, initialName]);
      }
      await first.arm('hold', 'Older choice');
      const held = waitForMessage(first.child, 'write-held');
      const olderSave = first.request(owner, 'Older choice');
      // Attach handlers immediately so a failed assertion cannot leave an
      // unobserved in-flight request rejection during teardown.
      const pending = [olderSave];
      olderSave.catch(() => {});
      try {
        await held;
        const latestSave = second.request(owner, 'Newest choice');
        latestSave.catch(() => {});
        pending.push(latestSave);
        const deadline = Date.now() + 8000;
        let waiting = false;
        do {
          const result = await pool.query(`SELECT 1 FROM pg_stat_activity
            WHERE application_name=$1 AND wait_event_type='Lock'
            AND query LIKE '%pg_advisory_xact_lock%'`, [`${prefix}-second`]);
          waiting = result.rowCount > 0;
          if (!waiting) await delay(20);
        } while (!waiting && Date.now() < deadline);
        assert.equal(waiting, true, 'newer save waits at the shared database lock, not a process-local queue');

        assert.deepEqual(await second.request(other, 'Other user Yard'),
          { status: 200, body: { name: 'Other user Yard' } },
          'another user saves successfully while the owner lock is held');
        first.child.send({ type: 'release' });
        assert.deepEqual(await olderSave, { status: 200, body: { name: 'Older choice' } });
        assert.deepEqual(await latestSave, { status: 200, body: { name: 'Newest choice' } });
        for (const server of [first, second]) {
          assert.deepEqual(await server.request(owner), { status: 200, body: { name: 'Newest choice' } });
          assert.deepEqual(await server.request(other), { status: 200, body: { name: 'Other user Yard' } });
        }
        const persisted = await pool.query('SELECT name,default_count_method FROM yard_personal_preferences WHERE user_id=$1', [owner]);
        assert.deepEqual(persisted.rows, [{ name: 'Newest choice', default_count_method: initialName ? 'bundles' : null }]);
      } finally {
        first.child.send({ type: 'release' });
        await Promise.allSettled(pending);
      }
    });
  }

  await t.test('failed write rolls back and releases the cross-process lock', async () => {
    await first.arm('fail', 'Rejected choice');
    assert.equal((await first.request(owner, 'Rejected choice')).status, 500);
    assert.deepEqual(await second.request(owner), { status: 200, body: { name: 'Newest choice' } });
    assert.deepEqual(await second.request(owner, 'Recovered choice'),
      { status: 200, body: { name: 'Recovered choice' } });
    assert.deepEqual(await first.request(owner), { status: 200, body: { name: 'Recovered choice' } });
    assert.deepEqual(await first.request(other), { status: 200, body: { name: 'Other user Yard' } });
  });
});
