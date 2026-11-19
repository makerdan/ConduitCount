-- One-time private Yard cleanup. Bind the confirmed owner, previewed item IDs
-- with their original note index, and the two exact sentences, in that order.
WITH expected AS (
  SELECT id, note_index
  FROM jsonb_to_recordset($2::jsonb) AS candidate(id uuid, note_index integer)
), cleared AS (
  UPDATE yard_items AS item
  SET id_notes = NULL
  FROM expected
  WHERE item.id = expected.id
    AND item.user_id = $1
    AND item.workspace_id IS NULL
    AND item.id_notes COLLATE "C" = CASE expected.note_index WHEN 1 THEN $3::text WHEN 2 THEN $4::text END
  RETURNING expected.note_index
)
SELECT count(*) FILTER (WHERE note_index = 1)::int AS first,
       count(*) FILTER (WHERE note_index = 2)::int AS second
FROM cleared
