// One-time catalog maintenance, deliberately not wired into imports or the API.
const colors = {
  IMC: new Map(Object.entries({ '1/2': 'yellow', '3/4': 'green', '1': 'orange', '1-1/4': 'green', '1-1/2': 'yellow', '2': 'orange', '2-1/2': 'yellow', '3': 'orange', '3-1/2': 'yellow', '4': 'orange' })),
  RMC: new Map(Object.entries({ '1/2': 'black', '3/4': 'red', '1': 'blue', '1-1/4': 'red', '1-1/2': 'black', '2': 'blue', '2-1/2': 'black', '3': 'blue', '3-1/2': 'black', '4': 'blue', '5': 'blue', '6': 'blue' })),
};

export function conduitIdentity({ description, expanded_description: expanded }) {
  // Both live descriptions must independently agree. A GAL or IMC SKU alone
  // cannot distinguish conduit from fittings, material, or a mislabeled size.
  const short = /^(\d+(?:-\d+\/\d+|\/\d+)?)\s*"\s+(IMC|RIGID) CONDUIT$/i.exec(description?.trim());
  const long = /^(\d+(?:-\d+\/\d+|\/\d+)?)-inch (intermediate metal conduit \(IMC\)|galvanized rigid conduit|rigid steel conduit)\.(?: Supplier lift-sheet footage is converted to pieces per lift using the item's \d+-foot stock length\.)?$/i.exec(expanded?.trim());
  if (!short || !long || short[1] !== long[1]) return null;
  const family = /^imc$/i.test(short[2]) ? 'IMC' : 'RMC';
  if ((family === 'IMC') !== /^intermediate/i.test(long[2])) return null;
  return { family, size: short[1], color: colors[family].get(short[1]) ?? null };
}

function planNote(note, color) {
  const guidance = `Usual size ID: ${color} thread-protector caps. Bundle tape may differ.`;
  // Treat unclear cap guidance as a conflict and leave it for human review.
  // Check every relevant clause so a matching sentence can't mask a conflict.
  const capClauses = (note ?? '').split(/[.!?;\r\n]+/u).map(line => line.trim()).filter(line =>
    /\b(?:caps?|thread[\s-]*protect\w*|end[\s-]*protect\w*)\b/i.test(line));
  if (capClauses.length) {
    const protector = '(?:thread[ -]?protect(?:or|ion|ive)? )?(?:end[ -]?)?caps?';
    const equivalent = new RegExp(String.raw`^(?:(?:usual size id: |(?:usually |typically )?)${color} ${protector}|${protector}(?: colou?r)?(?:\s*:\s*| (?:are |is )?(?:usually |typically )?)${color})$`, 'i');
    return { status: capClauses.every(clause => equivalent.test(clause)) ? 'equivalent' : 'conflicting' };
  }
  return { status: 'updated', note: note ? `${note}${note.endsWith('\n') ? '' : '\n'}${guidance}` : guidance };
}

export async function readPrivateCatalog(client, userId) {
  if (typeof userId !== 'string' || !userId) throw new Error('An explicit private Yard owner is required');
  return (await client.query(`SELECT id, user_id, vendor, sku, description, expanded_description, id_notes
    FROM yard_items WHERE workspace_id IS NULL AND user_id = $1 ORDER BY id`, [userId])).rows;
}

// Use one dedicated connection, in a transaction controlled by the caller.
// The reviewed rows are only a snapshot: each locked row must still match.
export async function applyReviewedCapNotes(client, userId, reviewed) {
  if (typeof userId !== 'string' || !userId) throw new Error('An explicit private Yard owner is required');
  if (new Set(reviewed.map(row => row.id)).size !== reviewed.length) throw new Error('Duplicate reviewed item ID');
  const outcomes = [];
  for (const expected of [...reviewed].sort((a, b) => a.id.localeCompare(b.id))) {
    const item = { vendor: expected.vendor, sku: expected.sku, ...conduitIdentity(expected) };
    if (!item.color) { outcomes.push({ ...item, status: 'unsupported' }); continue; }
    if (expected.user_id !== userId) { outcomes.push({ ...item, status: 'changed' }); continue; }
    const { rows: [current] } = await client.query(`SELECT vendor, sku, description, expanded_description, id_notes
      FROM yard_items WHERE id = $1 AND user_id = $2 AND workspace_id IS NULL FOR UPDATE`, [expected.id, userId]);
    if (!current || ['vendor', 'sku', 'description', 'expanded_description', 'id_notes'].some(key => current[key] !== expected[key])) {
      outcomes.push({ ...item, status: 'changed' }); continue;
    }
    const next = planNote(current.id_notes, item.color);
    if (next.status === 'updated') {
      const result = await client.query(`UPDATE yard_items SET id_notes = $3
        WHERE id = $1 AND user_id = $2 AND workspace_id IS NULL`, [expected.id, userId, next.note]);
      if (result.rowCount !== 1) throw new Error('Locked catalog update did not affect exactly one item');
    }
    outcomes.push({ ...item, id: expected.id, ...next });
  }
  return outcomes;
}
