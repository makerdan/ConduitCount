export type SuppliedCatalogEntry = {
  vendor: string;
  sku: string;
  description: string;
  expandedDescription: string;
  unitLength: 10 | 16 | 20;
  liftSizes: number[];
  idNotes: string | null;
};

export type CatalogGroupingItem = {
  vendor: string;
  sku: string;
  description: string;
  expandedDescription?: string | null;
};

export type CatalogItemGroup<T> = {
  type: string;
  items: T[];
};

export function suppliedCatalogKey(item: { vendor: string; sku: string }) {
  return `${item.vendor}\u0000${item.sku}`;
}

export function filterAvailableSuppliedItems<T extends { vendor: string; sku: string }>(
  entries: T[],
  existingItems: Array<{ vendor: string; sku: string }>,
) {
  const existingKeys = new Set(existingItems.map(suppliedCatalogKey));
  const seenKeys = new Set<string>();
  return entries.filter(entry => {
    const key = suppliedCatalogKey(entry);
    if (existingKeys.has(key) || seenKeys.has(key)) return false;
    seenKeys.add(key);
    return true;
  });
}

export function toggleSuppliedCatalogSelection(selectedKeys: Set<string>, key: string) {
  const next = new Set(selectedKeys);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

export function selectVisibleSuppliedCatalogItems<T extends { vendor: string; sku: string }>(
  selectedKeys: Set<string>,
  visibleEntries: T[],
) {
  const next = new Set(selectedKeys);
  for (const entry of visibleEntries) next.add(suppliedCatalogKey(entry));
  return next;
}

export function clearVisibleSuppliedCatalogItems<T extends { vendor: string; sku: string }>(
  selectedKeys: Set<string>,
  visibleEntries: T[],
) {
  const next = new Set(selectedKeys);
  for (const entry of visibleEntries) next.delete(suppliedCatalogKey(entry));
  return next;
}

export async function addSuppliedCatalogBatch<T, R>(
  entries: T[],
  addEntry: (entry: T) => Promise<R>,
) {
  const added: Array<{ entry: T; result: R }> = [];
  const failed: Array<{ entry: T; error: unknown }> = [];
  for (const entry of entries) {
    try {
      added.push({ entry, result: await addEntry(entry) });
    } catch (error) {
      failed.push({ entry, error });
    }
  }
  return { added, failed };
}

export const catalogTypeOrder = [
  'EMT',
  'Rigid conduit',
  'IMC',
  'PVC Schedule 40',
  'PVC Schedule 80',
  'PVC conduit',
  'Strut',
  'Other items',
];

const nominalSizeCodes: Record<string, number> = {
  '12': 0.5,
  '34': 0.75,
  '1': 1,
  '114': 1.25,
  '112': 1.5,
  '2': 2,
  '212': 2.5,
  '3': 3,
  '312': 3.5,
  '4': 4,
  '6': 6,
};

function catalogItemType(item: CatalogGroupingItem) {
  const text = `${item.sku} ${item.description} ${item.expandedDescription ?? ''}`;
  if (/\bEMT\b|^EMT/i.test(text)) return 'EMT';
  if (/\bIMC\b/i.test(text)) return 'IMC';
  if (/\bRIGID\b|^GAL\d/i.test(text)) return 'Rigid conduit';
  if (/\bPVC\b|^PVC|^80PVC/i.test(text)) {
    if (/\b(?:SCH(?:EDULE)?\.?\s*40|SCHEDULE\s*40)\b/i.test(text)) {
      return 'PVC Schedule 40';
    }
    if (/\b(?:SCH(?:EDULE)?\.?\s*80|SCHEDULE\s*80)\b/i.test(text) || /^80PVC/i.test(item.sku)) {
      return 'PVC Schedule 80';
    }
    return 'PVC conduit';
  }
  if (/\bSTRUT\b/i.test(text)) return 'Strut';
  return 'Other items';
}

function fractionValue(whole: string, numerator?: string, denominator?: string) {
  const base = Number(whole);
  return numerator && denominator ? base + Number(numerator) / Number(denominator) : base;
}

function catalogItemDiameter(item: CatalogGroupingItem, type: string) {
  if (type === 'Strut') return null;
  const descriptions = `${item.description} ${item.expandedDescription ?? ''}`;
  const inchSize = /(\d+)\s*-\s*(\d+)\s*\/\s*(\d+)\s*(?:"|″|-?\s*inches?\b)/i.exec(descriptions);
  if (inchSize) return fractionValue(inchSize[1], inchSize[2], inchSize[3]);
  const fractionSize = /(\d+)\s*\/\s*(\d+)\s*(?:"|″|-?\s*inches?\b)/i.exec(descriptions);
  if (fractionSize) return Number(fractionSize[1]) / Number(fractionSize[2]);
  const wholeSize = /(\d+(?:\.\d+)?)\s*(?:"|″|-?\s*inches?\b)/i.exec(descriptions);
  if (wholeSize) return Number(wholeSize[1]);

  const skuPrefixes = type === 'Rigid conduit'
    ? ['GAL']
    : type === 'PVC Schedule 80'
      ? ['80PVC']
      : type.startsWith('PVC')
        ? ['PVC']
        : [type];
  for (const prefix of skuPrefixes) {
    const code = item.sku.match(new RegExp(`^${prefix}(12|34|114|112|212|312|1|2|3|4|6)(?:$|[^0-9])`, 'i'))?.[1];
    if (code && nominalSizeCodes[code] !== undefined) return nominalSizeCodes[code];
  }
  return null;
}

export function catalogCardDescription(description: string) {
  if (!/\bPVC\s+conduit\b/i.test(description)) return { title: description };

  const scheduleToken = /\b(?:schedule\s+|sch\.?\s*)(40|80)\b/i;
  const schedule = description.match(scheduleToken)?.[1];
  const stockLengthToken = /(?:,\s*)?\b(?:10|20)(?:['’′](?!["”″])|[-\s]+(?:ft|feet|foot)\b)/i;
  const title = description
    .replace(scheduleToken, '')
    .replace(stockLengthToken, '')
    .replace(/\s+,/g, ',')
    .replace(/(?:,\s*){2,}/g, ', ')
    .replace(/^[\s,]+|[\s,]+$/g, '')
    .replace(/,\s*(?=[.!?]$)/, '')
    .replace(/[ \t]{2,}/g, ' ');

  return { title, schedule };
}

export function compareCatalogItems<T extends CatalogGroupingItem & { id?: string }>(
  left: T,
  right: T,
  type: string,
) {
  const leftDiameter = catalogItemDiameter(left, type);
  const rightDiameter = catalogItemDiameter(right, type);
  if (leftDiameter !== null || rightDiameter !== null) {
    if (leftDiameter === null) return 1;
    if (rightDiameter === null) return -1;
    if (leftDiameter !== rightDiameter) return leftDiameter - rightDiameter;
  }
  return left.vendor.localeCompare(right.vendor)
    || left.sku.localeCompare(right.sku)
    || left.description.localeCompare(right.description)
    || (left.id ?? '').localeCompare(right.id ?? '');
}

export function compareCatalogItemNames<T extends CatalogGroupingItem & { id?: string }>(
  left: T,
  right: T,
) {
  const leftName = catalogCardDescription(left.description).title;
  const rightName = catalogCardDescription(right.description).title;
  return leftName.localeCompare(rightName, 'en', { sensitivity: 'base', numeric: true })
    || leftName.localeCompare(rightName, 'en')
    || left.vendor.localeCompare(right.vendor)
    || left.sku.localeCompare(right.sku)
    || (left.id ?? '').localeCompare(right.id ?? '');
}

export function groupCatalogItemsByType<T extends CatalogGroupingItem>(items: T[]): CatalogItemGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const type = catalogItemType(item);
    const group = groups.get(type) ?? [];
    group.push(item);
    groups.set(type, group);
  }

  return catalogTypeOrder
    .filter(type => groups.has(type))
    .map(type => ({
      type,
      items: [...groups.get(type)!].sort((left, right) => compareCatalogItems(left, right, type)),
    }));
}

export function filterCatalogItems<T extends CatalogGroupingItem>(items: T[], query: string) {
  const search = query.trim().toLowerCase();
  if (!search) return items;
  return items.filter(item =>
    `${item.vendor} ${item.sku} ${item.description} ${item.expandedDescription ?? ''}`
      .toLowerCase()
      .includes(search),
  );
}

export function groupSuppliedCatalogByVendor<T extends { vendor: string; sku: string }>(
  entries: T[],
) {
  const sortedEntries = [...entries].sort(
    (left, right) =>
      left.vendor.localeCompare(right.vendor) || left.sku.localeCompare(right.sku),
  );
  const groups = new Map<string, T[]>();
  for (const entry of sortedEntries) {
    const vendorEntries = groups.get(entry.vendor) ?? [];
    vendorEntries.push(entry);
    groups.set(entry.vendor, vendorEntries);
  }
  return [...groups].map(([vendor, items]) => ({ vendor, items }));
}

export function suppliedEntryToCatalogInput(entry: SuppliedCatalogEntry) {
  return {
    vendor: entry.vendor,
    sku: entry.sku,
    description: entry.description,
    expandedDescription: entry.expandedDescription,
    unitLength: entry.unitLength,
    liftSizes: [...entry.liftSizes],
    idNotes: entry.idNotes,
    images: [],
  };
}
