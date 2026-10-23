export const MAX_COUNT_ENTRY_PHOTOS = 12;
export const MAX_COUNT_ENTRY_PHOTO_BYTES = 10 * 1024 * 1024;

export type CountEntryPhotoScope = {
  userId: string;
  workspaceId: string | null;
  sessionId: string;
  locationId: string | null;
  itemId: string;
};

export type CountEntryPhotoUpload = Omit<
  CountEntryPhotoScope,
  "sessionId" | "itemId"
> & {
  sessionId: string | null;
  itemId: string | null;
  objectPath: string;
  contentType: string;
  size: number;
};

export function countEntryPhotosMatchScope(
  paths: string[],
  uploads: CountEntryPhotoUpload[],
  scope: CountEntryPhotoScope,
): boolean {
  if (
    paths.length > MAX_COUNT_ENTRY_PHOTOS ||
    new Set(paths).size !== paths.length
  ) {
    return false;
  }

  const byPath = new Map(uploads.map((upload) => [upload.objectPath, upload]));
  return paths.every((path) => {
    if (!/^\/objects\/uploads\/[a-zA-Z0-9/_-]+$/.test(path) || path.includes("..")) {
      return false;
    }
    const upload = byPath.get(path);
    return Boolean(
      upload &&
        upload.workspaceId === scope.workspaceId &&
        (scope.workspaceId !== null || upload.userId === scope.userId) &&
        upload.sessionId === scope.sessionId &&
        upload.locationId === scope.locationId &&
        upload.itemId === scope.itemId &&
        upload.size > 0 &&
        upload.size <= MAX_COUNT_ENTRY_PHOTO_BYTES &&
        ["image/jpeg", "image/png", "image/webp"].includes(upload.contentType),
    );
  });
}

export function detectImageContentType(bytes: Uint8Array): string | null {
  if (bytes.length >= 8) {
    const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (pngSignature.every((value, index) => bytes[index] === value)) {
      return "image/png";
    }
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export function uploadedImageMatchesContent(
  expectedSize: number,
  expectedContentType: string,
  actualSize: number,
  header: Uint8Array,
): boolean {
  return (
    Number.isSafeInteger(actualSize) &&
    actualSize === expectedSize &&
    actualSize >= 12 &&
    actualSize <= MAX_COUNT_ENTRY_PHOTO_BYTES &&
    ["image/jpeg", "image/png", "image/webp"].includes(expectedContentType) &&
    detectImageContentType(header) === expectedContentType
  );
}
