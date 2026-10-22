export type SuppliedCatalogEntry = {
  vendor: string;
  sku: string;
  description: string;
  expandedDescription: string;
  unitLength: 10 | 16 | 20;
  liftSizes: number[];
  idNotes: string | null;
};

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
