export type CountEntryArithmetic = {
  primarySingles: number;
  primaryBundleCount: number;
  primaryBundleSize: number;
  overstockSingles: number;
  overstockLifts: Array<{ piecesPerLift: number; liftCount: number }>;
  damagedSingles?: number | null;
};

export type PhotoCountKind = 'primarySingles' | 'overstockSingles' | 'damagedSingles';
export type PhotoAppliedTotal = { itemId: string; quantity: number };

export function getPhotoCountDeltas(
  previousTotals: PhotoAppliedTotal[],
  nextTotals: PhotoAppliedTotal[],
  previousKind: PhotoCountKind | null,
  nextKind: PhotoCountKind,
): Array<{ itemId: string; kind: PhotoCountKind; delta: number }> {
  const previousByItem = new Map(previousTotals.map(total => [total.itemId, total.quantity]));
  const nextByItem = new Map(nextTotals.map(total => [total.itemId, total.quantity]));
  const deltas: Array<{ itemId: string; kind: PhotoCountKind; delta: number }> = [];
  for (const itemId of new Set([...previousByItem.keys(), ...nextByItem.keys()])) {
    const previous = previousByItem.get(itemId) ?? 0;
    const next = nextByItem.get(itemId) ?? 0;
    if (previous > 0 && previousKind && previousKind !== nextKind) {
      if (previous) deltas.push({ itemId, kind: previousKind, delta: -previous });
      if (next) deltas.push({ itemId, kind: nextKind, delta: next });
    } else if (next !== previous) {
      deltas.push({ itemId, kind: nextKind, delta: next - previous });
    }
  }
  return deltas;
}

export function searchCountCatalogItems<T extends { vendor: string; sku: string; description: string }>(items: T[], query: string): T[] {
  const normalized = query.trim().toLocaleLowerCase();
  return items.filter(item => `${item.vendor} ${item.sku} ${item.description}`.toLocaleLowerCase().includes(normalized));
}

export function getCountSessionProgress<T extends { id: string }>(
  items: T[],
  lines: Array<{ itemId: string; locationId: string | null; totalPieces: number }>,
  locationId: string | null,
): Array<{ item: T; counted: boolean; quantity: number }> {
  const savedLines = new Map(
    lines
      .filter(line => line.locationId === locationId)
      .map(line => [line.itemId, line]),
  );

  return items.map(item => {
    const savedLine = savedLines.get(item.id);
    return {
      item,
      counted: savedLine !== undefined,
      quantity: savedLine?.totalPieces ?? 0,
    };
  });
}

export function filterUncountedSessionProgress<T extends { counted: boolean }>(
  progress: T[],
  onlyUncounted: boolean,
): T[] {
  return onlyUncounted ? progress.filter(entry => !entry.counted) : progress;
}

export function searchCountSessionProgress<T extends {
  item: { vendor: string; sku: string; description: string };
}>(
  progress: T[],
  query: string,
): T[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return progress;
  return progress.filter(({ item }) =>
    `${item.vendor} ${item.sku} ${item.description}`.toLocaleLowerCase().includes(normalized),
  );
}

export function calculateCountEntryPieces(line: CountEntryArithmetic, bundlesEnabled: boolean, bundleSizeChosen: boolean): number {
  return line.primarySingles
    + (bundlesEnabled && bundleSizeChosen ? line.primaryBundleCount * line.primaryBundleSize : 0)
    + line.overstockSingles
    + line.overstockLifts.reduce((total, lift) => total + lift.piecesPerLift * lift.liftCount, 0)
    + (line.damagedSingles ?? 0);
}

export function countAfterBundleToggle(enabled: boolean, count: number): number {
  return enabled ? count : 0;
}

export function hasUnsavedCountEntryDraft(hasEditedLine: boolean, extraLiftSize: string, selectedPhotoCount: number): boolean {
  return hasEditedLine || extraLiftSize.trim().length > 0 || selectedPhotoCount > 0;
}

export function validateCountEntryForm(
  fields: Record<string, string>,
  options: { bundlesEnabled: boolean; bundleSizeChosen: boolean; liftSizes: number[]; photosReady: boolean; countKind?: 'primary' | 'area' | 'overstock' | 'damaged' },
): string | null {
  if (!options.photosReady) return 'Retry or remove each photo that has not finished uploading before saving.';
  const requiredField = options.countKind === 'overstock'
    ? 'overstockSingles'
    : options.countKind === 'damaged'
      ? 'damagedSingles'
      : 'primarySingles';
  const requiredLabel = options.countKind === 'overstock'
    ? 'overstock piece count'
    : options.countKind === 'damaged'
      ? 'damaged piece count'
      : 'primary-location piece count';
  if (fields[requiredField] === undefined || fields[requiredField] === '') return `Enter the ${requiredLabel}. Use 0 if there are none.`;
  if (options.bundlesEnabled && !options.bundleSizeChosen) return 'Choose a bundle size before saving.';
  if (options.bundlesEnabled && (fields.primaryBundleCount === undefined || fields.primaryBundleCount === '')) return 'Enter the bundle count. Use 0 if there are none.';
  if (options.liftSizes.some(size => fields[`lift-${size}`] === undefined || fields[`lift-${size}`] === '')) return 'Enter a lift quantity for each listed lift size. Use 0 if there are none.';
  if (Object.values(fields).some(value => value === '')) return 'Complete or clear each highlighted count field before saving.';
  for (const [key, value] of Object.entries(fields)) {
    if (key === 'dirty') continue;
    const quantity = Number(value);
    if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > 1_000_000) {
      return 'Enter whole-number counts from 0 to 1,000,000.';
    }
  }
  return null;
}
