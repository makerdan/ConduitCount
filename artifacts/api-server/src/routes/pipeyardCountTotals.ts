export type CountLineValues = {
  primarySingles: number;
  primaryBundleCount: number;
  primaryBundleSize: number;
  overstockSingles: number;
  overstockLifts: Array<{
    piecesPerLift: number;
    liftCount: number;
  }>;
};

export type CountLineWithUnitLength = {
  line: CountLineValues;
  unitLength: number;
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
): CountTotals {
  const totalPieces =
    line.primarySingles +
    line.primaryBundleCount * line.primaryBundleSize +
    line.overstockSingles +
    line.overstockLifts.reduce(
      (total, lift) => total + lift.piecesPerLift * lift.liftCount,
      0,
    );

  return {
    totalPieces,
    totalLinearFeet: totalPieces * unitLength,
  };
}

export function calculateCountSessionTotals(
  rows: CountLineWithUnitLength[],
): CountSessionTotals {
  return rows.reduce<CountSessionTotals>(
    (totals, { line, unitLength }) => {
      const lineTotals = calculateCountLineTotals(line, unitLength);
      totals.catalogItemCount += 1;
      totals.countedItemCount += lineTotals.totalPieces > 0 ? 1 : 0;
      totals.totalPieces += lineTotals.totalPieces;
      totals.totalLinearFeet += lineTotals.totalLinearFeet;
      return totals;
    },
    {
      catalogItemCount: 0,
      countedItemCount: 0,
      totalPieces: 0,
      totalLinearFeet: 0,
    },
  );
}
