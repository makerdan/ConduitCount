export type CountLineValues = {
  primarySingles: number;
  primaryBundleCount: number;
  primaryBundleSize: number;
  overstockSingles: number;
  damagedSingles?: number;
  overstockLifts: Array<{
    piecesPerLift: number;
    liftCount: number;
  }>;
};

export type CountLineWithUnitLength = {
  line: CountLineValues;
  unitLength: number;
  unitLengthSnapshot?: number | null;
  itemId?: string;
};

export type CountTotals = {
  totalPieces: number;
  totalLinearFeet: number;
};

export type CountSessionTotals = CountTotals & {
  catalogItemCount: number;
  countedItemCount: number;
};

export function calculateCountLineTotals(
  line: CountLineValues,
  unitLength: number,
  unitLengthSnapshot?: number | null,
): CountTotals {
  const totalPieces =
    line.primarySingles +
    line.primaryBundleCount * line.primaryBundleSize +
    line.overstockSingles +
    (line.damagedSingles ?? 0) +
    line.overstockLifts.reduce(
      (total, lift) => total + lift.piecesPerLift * lift.liftCount,
      0,
    );

  return {
    totalPieces,
    totalLinearFeet: totalPieces * (unitLengthSnapshot ?? unitLength),
  };
}

export function calculateCountSessionTotals(
  rows: CountLineWithUnitLength[],
): CountSessionTotals {
  const itemTotals = new Map<string, CountTotals>();
  const result = rows.reduce<CountSessionTotals>(
    (totals, { line, unitLength, unitLengthSnapshot, itemId }, index) => {
      const lineTotals = calculateCountLineTotals(
        line,
        unitLength,
        unitLengthSnapshot,
      );
      totals.totalPieces += lineTotals.totalPieces;
      totals.totalLinearFeet += lineTotals.totalLinearFeet;
      const key = itemId ?? `row-${index}`;
      const item = itemTotals.get(key) ?? { totalPieces: 0, totalLinearFeet: 0 };
      item.totalPieces += lineTotals.totalPieces;
      item.totalLinearFeet += lineTotals.totalLinearFeet;
      itemTotals.set(key, item);
      return totals;
    },
    {
      catalogItemCount: 0,
      countedItemCount: 0,
      totalPieces: 0,
      totalLinearFeet: 0,
    },
  );
  result.catalogItemCount = itemTotals.size;
  result.countedItemCount = [...itemTotals.values()].filter(
    (item) => item.totalPieces > 0,
  ).length;
  return result;
}
