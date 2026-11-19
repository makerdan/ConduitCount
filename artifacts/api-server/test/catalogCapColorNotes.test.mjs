import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { applyReviewedCapNotes, conduitIdentity, readPrivateCatalog } from '../scripts/catalog-cap-color-notes.mjs';

const description = (family, size) => ({
  description: `${size}" ${family === 'IMC' ? 'IMC' : 'RIGID'} CONDUIT`,
  expanded_description: `${size}-inch ${family === 'IMC' ? 'intermediate metal conduit (IMC)' : 'galvanized rigid conduit'}.`,
});
const guidance = color => `Usual size ID: ${color} thread-protector caps. Bundle tape may differ.`;

test('R1: cap guidance is tied to confirmed family and trade size', () => {
  for (const [size, imc, rmc] of [
    ['1/2', 'yellow', 'black'], ['3/4', 'green', 'red'], ['1', 'orange', 'blue'],
    ['1-1/4', 'green', 'red'], ['1-1/2', 'yellow', 'black'], ['2', 'orange', 'blue'],
    ['2-1/2', 'yellow', 'black'], ['3', 'orange', 'blue'], ['3-1/2', 'yellow', 'black'],
    ['4', 'orange', 'blue'], ['5', null, 'blue'], ['6', null, 'blue'],
  ]) {
    for (const [family, color] of [['IMC', imc], ['RMC', rmc]]) {
      assert.deepEqual(conduitIdentity(description(family, size)), { family, size, color });
    }
  }
  assert.equal(conduitIdentity({ sku: 'GAL2', description: '2" RIGID CONDUIT', expanded_description: '2-inch rigid PVC conduit.' }), null);
  assert.equal(conduitIdentity({ ...description('RMC', '2'), description: '1" RIGID CONDUIT' }), null);
  assert.equal(conduitIdentity({ ...description('RMC', '2'), description: '2" IMC CONDUIT' }), null);
  assert.equal(conduitIdentity({ sku: 'GAL2', description: '2" EMT CONDUIT' }), null);
});

test('R2: a private Yard notes-only transaction respects the reviewed snapshot and is repeat-safe', { timeout: 15000 }, async () => {
  const { pool } = await import('@workspace/db');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE TEMP TABLE yard_items (LIKE public.yard_items INCLUDING DEFAULTS) ON COMMIT DROP');
    const owner = 'fixture-owner';
    const insert = async ({ family = 'IMC', size = '1/2', note = null, user = owner, workspace = null, details = description(family, size) } = {}) => {
      const id = randomUUID();
      await client.query(`INSERT INTO pg_temp.yard_items
        (id,user_id,workspace_id,vendor,sku,description,expanded_description,unit_length,lift_sizes,id_notes,images)
        VALUES ($1::uuid,$2,$3,'Fixture',$1::uuid::text,$4,$5,10,ARRAY[37],$6,ARRAY['fixture-image'])`,
      [id, user, workspace, details.description, details.expanded_description, note]);
      return id;
    };
    const blank = await insert();
    const custom = await insert({ family: 'RMC', size: '5', note: '  Keep exactly.\n' });
    const equivalent = await insert({ note: 'Caps are usually yellow.' });
    const conflicting = await insert({ note: `${guidance('yellow')} Replace with red caps.` });
    const edited = await insert();
    const relabeled = await insert();
    const moved = await insert();
    const shared = await insert({ workspace: randomUUID() });
    const other = await insert({ user: 'different-owner' });
    const unsupported = await insert({ size: '6' });
    const nonTarget = await insert({ details: { description: '1/2" EMT CONDUIT', expanded_description: '1/2-inch EMT conduit.' } });
    const snapshot = async () => (await client.query('SELECT * FROM pg_temp.yard_items ORDER BY id')).rows;
    const privateRows = await readPrivateCatalog(client, owner);
    assert.ok(!privateRows.some(row => row.id === shared || row.id === other));
    const reviewed = [...privateRows, ...(await snapshot()).filter(row => row.id === shared || row.id === other)];
    await client.query('UPDATE pg_temp.yard_items SET id_notes = $1 WHERE id = $2', ['New custom text', edited]);
    await client.query('UPDATE pg_temp.yard_items SET description = $1 WHERE id = $2', ['Renamed', relabeled]);
    await client.query('UPDATE pg_temp.yard_items SET workspace_id = $1 WHERE id = $2', [randomUUID(), moved]);
    const before = await snapshot();
    const apply = () => applyReviewedCapNotes(client, owner, reviewed);
    const first = Object.fromEntries((await apply()).map(outcome => [outcome.sku, outcome.status]));
    assert.deepEqual(first, {
      [blank]: 'updated', [custom]: 'updated', [equivalent]: 'equivalent', [conflicting]: 'conflicting',
      [edited]: 'changed', [relabeled]: 'changed', [moved]: 'changed', [shared]: 'changed', [other]: 'changed',
      [unsupported]: 'unsupported', [nonTarget]: 'unsupported',
    });
    const notes = { [blank]: guidance('yellow'), [custom]: `  Keep exactly.\n${guidance('blue')}` };
    const after = before.map(row => Object.hasOwn(notes, row.id) ? { ...row, id_notes: notes[row.id] } : row);
    assert.deepEqual(await snapshot(), after);
    assert.ok((await apply()).every(outcome => outcome.status !== 'updated'));
    assert.ok((await applyReviewedCapNotes(client, owner, (await readPrivateCatalog(client, owner)).filter(row => Object.hasOwn(notes, row.id))))
      .every(outcome => outcome.status === 'equivalent'));
    assert.deepEqual(await snapshot(), after);
  } finally {
    try { await client.query('ROLLBACK'); } finally { client.release(); await pool.end(); }
  }
});
