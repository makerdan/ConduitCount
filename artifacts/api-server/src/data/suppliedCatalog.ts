export type SuppliedCatalogItem = {
  vendor: string;
  sku: string;
  description: string;
  expandedDescription: string;
  unitLength: 10 | 16 | 20;
  liftSizes: number[];
  idNotes: string | null;
};

const item = (
  vendor: string,
  sku: string,
  description: string,
  expandedDescription: string,
  unitLength: SuppliedCatalogItem["unitLength"],
  liftSizes: number[] = [],
  idNotes: string | null = null,
): SuppliedCatalogItem => ({
  vendor,
  sku,
  description,
  expandedDescription: liftSizes.length
    ? `${expandedDescription} Supplier lift-sheet footage is converted to pieces per lift using the item's ${unitLength}-foot stock length.`
    : expandedDescription,
  unitLength,
  liftSizes,
  idNotes,
});

const conduitLengthNote =
  "The lift sheet lists footage. Presets use footage divided by the item's 10-foot stock length; verify the stock length if the label differs.";

export const suppliedCatalog: SuppliedCatalogItem[] = [
  item("HDN", "H1320SX10PG", "H-132-OS X 10' PRE GALV STRUT", "H-132-OS strut channel, 10 feet long, pre-galvanized.", 10),
  item("BLI", "B54SH120GLV", "BLTD 13/16X1-5/8X120 14GA PGLV SLTD 9/16X1-1/8 2\"", "B-Line slotted strut channel, 13/16 × 1-5/8-inch profile, 120 inches (10 feet) long, 14 gauge, pre-galvanized; 9/16 × 1-1/8-inch slots spaced 2 inches apart.", 10),
  item("CON", "GAL12", '1/2" RIGID CONDUIT', '1/2-inch galvanized rigid conduit.', 10, [250], conduitLengthNote),
  item("CON", "GAL34", '3/4" RIGID CONDUIT', '3/4-inch galvanized rigid conduit.', 10, [200], conduitLengthNote),
  item("CON", "GAL114", '1-1/4" RIGID CONDUIT', '1-1/4-inch galvanized rigid conduit.', 10, [90], conduitLengthNote),
  item("MPW", "TXU0NC0R200A16FT", "200A OH MTR POLE TYLER AREA", "200-amp overhead meter pole, 16 feet long, Tyler-area designation.", 16),
  item("CON", "GAL212", '2-1/2" RIGID CONDUIT', '2-1/2-inch galvanized rigid conduit.', 10, [37], conduitLengthNote),
  item("CON", "EMT34RED", '3/4" EMT RED', '3/4-inch electrical metallic tubing conduit with a red finish.', 10),
  item("CON", "GAL3", '3" RIGID CONDUIT', '3-inch galvanized rigid conduit.', 10, [30], conduitLengthNote),
  item("CON", "EMT1BLUE", '1" EMT BLUE', '1-inch electrical metallic tubing conduit with a blue finish.', 10),
  item("CON", "GAL2", '2" RIGID CONDUIT', '2-inch galvanized rigid conduit.', 10, [60], conduitLengthNote),
  item("CON", "EMT12", '1/2" EMT CONDUIT', '1/2-inch electrical metallic tubing conduit.', 10, [700], conduitLengthNote),
  item("PVC", "80PVC1", 'SCH 80 1" 10\' PVC CONDUIT', 'Schedule 80, 1-inch, 10-foot polyvinyl chloride (PVC) conduit.', 10, [360]),
  item("PVC", "PVC4X20", 'SCH 40 4" 20\' PVC CONDUIT', 'Schedule 40, 4-inch, 20-foot polyvinyl chloride (PVC) conduit.', 20, [57]),
  item("CON", "IMC4", '4" IMC CONDUIT', '4-inch intermediate metal conduit (IMC).', 10, [24], conduitLengthNote),
  item("CON", "GAL112", '1-1/2" RIGID CONDUIT', '1-1/2-inch galvanized rigid conduit.', 10, [80], conduitLengthNote),
  item("PVC", "PVC2X20", 'SCH 40 2" 20\' PVC CONDUIT', 'Schedule 40, 2-inch, 20-foot polyvinyl chloride (PVC) conduit.', 20, [140]),
  item("PVC", "PVC34", 'SCH 40 3/4" 10\' PVC CONDUIT', 'Schedule 40, 3/4-inch, 10-foot polyvinyl chloride (PVC) conduit.', 10, [440]),
  item("CON", "EMT212", '2-1/2" EMT CONDUIT', '2-1/2-inch electrical metallic tubing conduit.', 10, [61], conduitLengthNote),
  item("CON", "EMT4", '4" EMT CONDUIT', '4-inch electrical metallic tubing conduit.', 10, [30], conduitLengthNote),
  item("CON", "EMT3", '3" EMT CONDUIT', '3-inch electrical metallic tubing conduit.', 10, [51], conduitLengthNote),
  item("CON", "EMT312", '3-1/2" EMT CONDUIT', '3-1/2-inch electrical metallic tubing conduit.', 10, [37], conduitLengthNote),
  item("PVC", "80PVC34", 'SCH 80 3/4" 10\' PVC CONDUIT', 'Schedule 80, 3/4-inch, 10-foot polyvinyl chloride (PVC) conduit.', 10, [440]),
  item("PVC", "80PVC2", 'SCH 80 2" 10\' PVC CONDUIT', 'Schedule 80, 2-inch, 10-foot polyvinyl chloride (PVC) conduit.', 10, [140]),
  item("PVC", "80PVC3", 'SCH 80 3" 10\' PVC CONDUIT', 'Schedule 80, 3-inch, 10-foot polyvinyl chloride (PVC) conduit.', 10, [88]),
  item("PVC", "PVC312", 'SCH 40 3-1/2" 10\' PVC CONDUIT', 'Schedule 40, 3-1/2-inch, 10-foot polyvinyl chloride (PVC) conduit.', 10, [63]),
  item("PVC", "PVC3", 'SCH 40 3" 10\' PVC CONDUIT', 'Schedule 40, 3-inch, 10-foot polyvinyl chloride (PVC) conduit.', 10, [88]),
  item("CON", "EMT114", '1-1/4" EMT CONDUIT', '1-1/4-inch electrical metallic tubing conduit.', 10, [200], conduitLengthNote),
  item("PVC", "PVC112", 'SCH 40 1-1/2" 10\' PVC CONDUIT', 'Schedule 40, 1-1/2-inch, 10-foot polyvinyl chloride (PVC) conduit.', 10, [225]),
  item("PVC", "80PVC114", 'SCH 80 1-1/4" 10\' PVC CONDUIT', 'Schedule 80, 1-1/4-inch, 10-foot polyvinyl chloride (PVC) conduit.', 10, [330]),
  item("PVC", "PVC212", 'SCH 40 2-1/2" 10\' PVC CONDUIT', 'Schedule 40, 2-1/2-inch, 10-foot polyvinyl chloride (PVC) conduit.', 10, [93]),
  item("CON", "EMT34", '3/4" EMT CONDUIT', '3/4-inch electrical metallic tubing conduit.', 10, [500], conduitLengthNote),
  item("CON", "EMT112", '1-1/2" EMT CONDUIT', '1-1/2-inch electrical metallic tubing conduit.', 10, [150], conduitLengthNote),
  item("CON", "EMT1", '1" EMT CONDUIT', '1-inch electrical metallic tubing conduit.', 10, [300], conduitLengthNote),
  item("CON", "EMT2", '2" EMT CONDUIT', '2-inch electrical metallic tubing conduit.', 10, [120], conduitLengthNote),
  item("CON", "IMC2", '2" IMC CONDUIT', '2-inch intermediate metal conduit (IMC).', 10, [80], conduitLengthNote),
  item("PVC", "80PVC4", 'SCH 80 4" 10\' PVC CONDUIT', 'Schedule 80, 4-inch, 10-foot polyvinyl chloride (PVC) conduit.', 10, [57]),
  item("PVC", "80PVC112", 'SCH 80 1-1/2" 10\' PVC CONDUIT', 'Schedule 80, 1-1/2-inch, 10-foot polyvinyl chloride (PVC) conduit.', 10, [225]),
  item("CON", "IMC212", '2-1/2" IMC CONDUIT', '2-1/2-inch intermediate metal conduit (IMC).', 10, [37], conduitLengthNote),
  item("CON", "IMC12", '1/2" IMC CONDUIT', '1/2-inch intermediate metal conduit (IMC).', 10, [350], conduitLengthNote),
  item("CON", "IMC34", '3/4" IMC CONDUIT', '3/4-inch intermediate metal conduit (IMC).', 10, [250], conduitLengthNote),
  item("CON", "IMC114", '1-1/4" IMC CONDUIT', '1-1/4-inch intermediate metal conduit (IMC).', 10, [135], conduitLengthNote),
  item("CON", "IMC112", '1-1/2" IMC CONDUIT', '1-1/2-inch intermediate metal conduit (IMC).', 10, [110], conduitLengthNote),
  item("CON", "IMC3", '3" IMC CONDUIT', '3-inch intermediate metal conduit (IMC).', 10, [30], conduitLengthNote),
  item("PVC", "PVC12", 'SCH 40 1/2" 10\' PVC CONDUIT', 'Schedule 40, 1/2-inch, 10-foot polyvinyl chloride (PVC) conduit.', 10, [600]),
  item("PVC", "PVC2", 'SCH 40 2" 10\' PVC CONDUIT', 'Schedule 40, 2-inch, 10-foot polyvinyl chloride (PVC) conduit.', 10, [70, 140]),
  item("PVC", "PVC1", 'SCH 40 1" 10\' PVC CONDUIT', 'Schedule 40, 1-inch, 10-foot polyvinyl chloride (PVC) conduit.', 10, [360]),
  item("PVC", "PVC114", 'SCH 40 1-1/4" 10\' PVC CONDUIT', 'Schedule 40, 1-1/4-inch, 10-foot polyvinyl chloride (PVC) conduit.', 10, [330]),
  item("PVC", "PVC6", 'SCH 40 6" 10\' PVC CONDUIT', 'Schedule 40, 6-inch, 10-foot polyvinyl chloride (PVC) conduit.', 10, [26]),
  item("PVC", "PVC4", 'SCH 40 4" 10\' PVC CONDUIT', 'Schedule 40, 4-inch, 10-foot polyvinyl chloride (PVC) conduit.', 10, [57]),
];

export function listSuppliedCatalog() {
  return [...suppliedCatalog].sort(
    (left, right) =>
      left.vendor.localeCompare(right.vendor) || left.sku.localeCompare(right.sku),
  );
}

export type SuppliedCatalogImportRow = SuppliedCatalogItem & {
  images: string[];
  userId: string;
};

export type SuppliedCatalogInsertIfMissing = (
  rows: SuppliedCatalogImportRow[],
) => Promise<Array<{ id: string }>>;

export async function importSuppliedCatalogForUser(
  userId: string,
  insertIfMissing: SuppliedCatalogInsertIfMissing,
) {
  const inserted = await insertIfMissing(
    suppliedCatalog.map((catalogItem) => ({
      ...catalogItem,
      images: [],
      userId,
    })),
  );

  return {
    total: suppliedCatalog.length,
    created: inserted.length,
    existing: suppliedCatalog.length - inserted.length,
  };
}
