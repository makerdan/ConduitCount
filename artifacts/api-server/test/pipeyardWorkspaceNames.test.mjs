import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';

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
  let expectedPersonalNameRequest = null;
  let personalNameRequestSeenResolve = () => {};
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.method === 'PUT' && req.path === '/api/yard/personal-name'
      && req.body?.name === expectedPersonalNameRequest) {
      personalNameRequestSeenResolve();
    }
    next();
  });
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

      const olderName = 'Older owner choice';
      const latestName = 'Latest owner choice';
      let delayedQueryReachedResolve;
      const delayedQueryReached = new Promise(resolve => { delayedQueryReachedResolve = resolve; });
      let releaseDelayedQuery;
      const delayedQueryGate = new Promise(resolve => { releaseDelayedQuery = resolve; });
      const originalPoolQuery = pool.query;
      let shouldDelayOlderQuery = true;
      pool.query = function (...args) {
        const queryText = typeof args[0] === 'string' ? args[0] : args[0]?.text;
        const values = Array.isArray(args[1]) ? args[1] : args[0]?.values;
        if (shouldDelayOlderQuery
          && /yard_personal_preferences/i.test(queryText ?? '')
          && values?.includes(olderName)) {
          shouldDelayOlderQuery = false;
          delayedQueryReachedResolve();
          return delayedQueryGate.then(() => originalPoolQuery.apply(this, args));
        }
        return originalPoolQuery.apply(this, args);
      };

      let latestRequestArrivedResolve;
      const latestRequestArrived = new Promise(resolve => { latestRequestArrivedResolve = resolve; });
      expectedPersonalNameRequest = latestName;
      personalNameRequestSeenResolve = latestRequestArrivedResolve;
      try {
        const olderSave = request('/personal-name', 'PUT', { name: olderName });
        await delayedQueryReached;
        const latestSave = request('/personal-name', 'PUT', { name: latestName });
        await latestRequestArrived;
        releaseDelayedQuery();

        assert.deepEqual(await olderSave, { status: 200, body: { name: olderName } });
        assert.deepEqual(await latestSave, { status: 200, body: { name: latestName } });
        assert.equal((await request('/personal-name')).body.name, latestName,
          'the most recently received save remains stored after the older write is released');
        assert.equal((await pool.query(
          'SELECT name FROM yard_personal_preferences WHERE user_id=$1', [actors.owner],
        )).rows[0].name, latestName);
        actor = actors.outsider;
        assert.equal((await request('/personal-name')).body.name, 'Outsider Yard',
          'another user keeps their own preference');
        actor = actors.owner;
      } finally {
        releaseDelayedQuery();
        pool.query = originalPoolQuery;
        expectedPersonalNameRequest = null;
      }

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
    await pool.end();
  }
});
