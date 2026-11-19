import type { CatalogItem, CountLine, CountSessionDetail } from '@workspace/api-client-react';
import { orderCountLocations } from './count-areas';

export function buildCountReport(session: CountSessionDetail, items: CatalogItem[], yard: string) {
  const catalog = new Map(items.map(item => [item.id, item]));
  const locations = orderCountLocations(session.locations);
  const groups = new Map(locations.map(location => [location.id, {
    name: location.name,
    rows: [] as (CountLine & { vendor: string; sku: string; description: string; length: number })[],
    pieces: 0, feet: 0,
  }]));
  let pieces = 0, feet = 0;
  for (const line of session.lines) {
    const item = catalog.get(line.itemId);
    if (!item) throw new Error('A saved item could not be loaded. Retry the report.');
    let group = groups.get(line.locationId);
    if (!group) {
      // A legacy primary row has identity null, not the ID of a physical area.
      group = { name: line.locationName, rows: [], pieces: 0, feet: 0 };
      groups.set(line.locationId, group);
    }
    group.rows.push({
      ...line, vendor: item.vendor, sku: item.sku, description: item.description,
      length: line.unitLengthSnapshot ?? item.unitLength,
    });
    pieces += line.totalPieces;
    feet += line.totalLinearFeet;
    group.pieces += line.totalPieces;
    group.feet += line.totalLinearFeet;
  }
  return { yard, title: session.title, date: session.countDate, status: session.status,
    pieces, feet, groups, rowCount: session.lines.length };
}

export type CountReport = ReturnType<typeof buildCountReport>;
