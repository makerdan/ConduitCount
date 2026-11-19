import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const notes = [
  'Perhaps the way the exported PDF is formatted and laid out in Master Reel Counter would be useful with this app too.',
  "The lift sheet lists footage. Presets use footage divided by the item's 10-foot stock length; verify the stock length if the label differs.",
];

test('one-time cleanup clears only previewed exact notes in the private Yard', { timeout: 15000 }, async () => {
  const sql = await readFile(new URL('./fixtures/catalogIdNotesCleanup.sql', import.meta.url), 'utf8');
  const { pool } = await import('@workspace/db');
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('CREATE TEMP TABLE yard_items (LIKE public.yard_items INCLUDING DEFAULTS) ON COMMIT DROP');

      const owner = 'fixture-owner';
      const shared = randomUUID();
      const fixtures = [
        [owner, null, notes[0], 1, true],
        [owner, null, notes[1], 2, true],
        [owner, null, notes[0], 1, false], // Edited between scan and write.
        [owner, null, notes[1], 2, false], // Changed to the other listed note.
        [owner, null, notes[1], null, false], // Exact, but not in the preview.
        [owner, null, `${notes[0]} Additional context.`, 1, false],
        [owner, null, ` ${notes[0]}`, 1, false],
        [owner, null, `${notes[1]}\n`, 2, false],
        [owner, null, `${notes[1]}"`, 2, false],
        [owner, null, notes[1].replace("item's", 'item’s'), 2, false],
        [owner, null, null, null, false],
        [owner, null, '', null, false],
        ['other-owner', null, notes[0], 1, false],
        [owner, shared, notes[1], 2, false],
      ].map(([userId, workspaceId, note, noteIndex, clear]) => ({
        id: randomUUID(), userId, workspaceId, note, noteIndex, clear,
      }));
      for (const row of fixtures) {
        await client.query(`INSERT INTO pg_temp.yard_items
          (id,user_id,workspace_id,vendor,sku,description,expanded_description,unit_length,lift_sizes,id_notes,images)
          VALUES($1::uuid,$2,$3,'Fixture',$1::uuid::text,'Keep description','Keep expanded',10,ARRAY[37],$4,ARRAY['fixture-image'])`,
        [row.id, row.userId, row.workspaceId, row.note]);
      }
      // Include wrong-scope IDs and near-matches deliberately to test the write
      // predicates independently of the preview filters.
      const expected = fixtures.filter(row => row.noteIndex).map(row => ({ id: row.id, note_index: row.noteIndex }));
      await client.query('UPDATE pg_temp.yard_items SET id_notes = $1 WHERE id = $2', ['Edited note', fixtures[2].id]);
      await client.query('UPDATE pg_temp.yard_items SET id_notes = $1 WHERE id = $2', [notes[0], fixtures[3].id]);
      const snapshot = async () => (await client.query('SELECT * FROM pg_temp.yard_items ORDER BY id')).rows;
      const before = await snapshot();
      const apply = async () => (await client.query(sql, [owner, JSON.stringify(expected), ...notes])).rows;

      assert.deepEqual(await apply(), [{ first: 1, second: 1 }]);
      const clearedIds = new Set(fixtures.filter(row => row.clear).map(row => row.id));
      const after = before.map(row => clearedIds.has(row.id) ? { ...row, id_notes: null } : row);
      assert.deepEqual(await snapshot(), after);
      assert.deepEqual(await apply(), [{ first: 0, second: 0 }]);
      assert.deepEqual(await snapshot(), after);
    } finally {
      try { await client.query('ROLLBACK'); } finally { client.release(); }
    }
  } finally {
    await pool.end();
  }
});
