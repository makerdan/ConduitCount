export type PrivateCopyCatalogItem = {
  id: string;
  vendor: string;
  sku: string;
  images: string[];
};

export type PrivateCopyCountLine = {
  sessionId: string;
  itemId: string;
  entryPhotos?: string[];
};

export type PrivateCopyPhotoSet = {
  photos: Array<{ objectPath: string }>;
};

export function uniquePrivatePhotoPaths(
  items: PrivateCopyCatalogItem[],
  lines: Pick<PrivateCopyCountLine, "entryPhotos">[] = [],
  photoSets: PrivateCopyPhotoSet[] = [],
): string[] {
  return [
    ...new Set([
      ...items.flatMap((item) => item.images),
      ...lines.flatMap((line) => line.entryPhotos ?? []),
      ...photoSets.flatMap((photoSet) => photoSet.photos.map((photo) => photo.objectPath)),
    ]),
  ];
}

export function findPrivateCatalogConflicts(
  sourceItems: Pick<PrivateCopyCatalogItem, "vendor" | "sku">[],
  workspaceItems: Pick<PrivateCopyCatalogItem, "vendor" | "sku">[],
) {
  const existing = new Set(workspaceItems.map((item) => catalogItemKey(item.vendor, item.sku)));
  return sourceItems.filter((item) => existing.has(catalogItemKey(item.vendor, item.sku)));
}

export function remapPrivateCountLineReferences(
  lines: PrivateCopyCountLine[],
  sessionIds: Map<string, string>,
  itemIds: Map<string, string>,
) {
  return lines.map((line) => {
    const sessionId = sessionIds.get(line.sessionId);
    const itemId = itemIds.get(line.itemId);
    if (!sessionId || !itemId) {
      throw new Error("A private count line references catalog or session data that is not being copied.");
    }
    return { sessionId, itemId };
  });
}

export function remapPrivatePhotoPaths(
  paths: string[],
  imagePaths: Map<string, string>,
): string[] {
  return paths.map((path) => {
    const copiedPath = imagePaths.get(path);
    if (!copiedPath) {
      throw new Error("A private catalog photo was not copied.");
    }
    return copiedPath;
  });
}

function catalogItemKey(vendor: string, sku: string) {
  return `${vendor}\u0000${sku}`;
}
