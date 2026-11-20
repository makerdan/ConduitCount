import type {
  PhotoPileAppliedCountKind,
  PhotoPileAppliedTotal,
  PhotoPilePin,
} from "@workspace/db";
import {
  MAX_COUNT_ENTRY_PHOTOS,
  MAX_COUNT_ENTRY_PHOTO_BYTES,
} from "./countEntryAttachments";
import { isPhotoSetImagePath } from "./photoSetPaths";

export const MAX_PHOTO_PIN_QUANTITY = 1_000_000;

export type CountPhotoSetUpload = {
  objectPath: string;
  userId: string;
  workspaceId: string | null;
  sessionId: string | null;
  locationId: string | null;
  photoSetId: string | null;
  itemId?: string | null;
  contentType: string;
  size: number;
};

export type CountPhotoSetScope = {
  userId: string;
  workspaceId: string | null;
  sessionId: string;
  locationId: string | null;
  photoSetId: string;
};

export function countPhotoSetPhotosMatchScope(
  paths: string[],
  uploads: CountPhotoSetUpload[],
  scope: CountPhotoSetScope,
): boolean {
  if (paths.length > MAX_COUNT_ENTRY_PHOTOS || new Set(paths).size !== paths.length) {
    return false;
  }
  const byPath = new Map(uploads.map((upload) => [upload.objectPath, upload]));
  return paths.every((path) => {
    if (!isPhotoSetImagePath(path) && (!/^\/objects\/uploads\/[a-zA-Z0-9/_-]+$/.test(path) || path.includes(".."))) {
      return false;
    }
    const upload = byPath.get(path);
    return Boolean(
      upload &&
        upload.workspaceId === scope.workspaceId &&
        (scope.workspaceId !== null || upload.userId === scope.userId) &&
        upload.sessionId === scope.sessionId &&
        upload.locationId === scope.locationId &&
        upload.photoSetId === scope.photoSetId &&
        (upload.itemId === undefined || upload.itemId === null) &&
        upload.size > 0 &&
        upload.size <= MAX_COUNT_ENTRY_PHOTO_BYTES &&
        ["image/jpeg", "image/png", "image/webp"].includes(upload.contentType),
    );
  });
}

export function sumPhotoPinTotals(pins: PhotoPilePin[]): PhotoPileAppliedTotal[] {
  const totals = new Map<string, number>();
  for (const pin of pins) {
    if (
      !pin.itemId ||
      !Number.isSafeInteger(pin.quantity) ||
      pin.quantity < 0 ||
      pin.quantity > MAX_PHOTO_PIN_QUANTITY
    ) {
      throw new Error("Pin quantities must be whole numbers from 0 to 1,000,000.");
    }
    const next = (totals.get(pin.itemId) ?? 0) + pin.quantity;
    if (!Number.isSafeInteger(next) || next > MAX_PHOTO_PIN_QUANTITY) {
      throw new Error("A catalog item's combined pin quantity cannot exceed 1,000,000.");
    }
    totals.set(pin.itemId, next);
  }
  return [...totals].map(([itemId, quantity]) => ({ itemId, quantity }));
}

export function calculatePhotoPinApplyPlan(
  nextTotals: PhotoPileAppliedTotal[],
  previousTotals: PhotoPileAppliedTotal[],
  currentCounts: Map<string, number>,
  targetKind: PhotoPileAppliedCountKind,
  previousKind: PhotoPileAppliedCountKind | null,
): Array<{ itemId: string; kind: PhotoPileAppliedCountKind; quantity: number }> {
  const nextByItem = new Map(nextTotals.map(({ itemId, quantity }) => [itemId, quantity]));
  const previousByItem = new Map(previousTotals.map(({ itemId, quantity }) => [itemId, quantity]));
  const itemIds = new Set([...nextByItem.keys(), ...previousByItem.keys()]);
  const plan: Array<{ itemId: string; kind: PhotoPileAppliedCountKind; quantity: number }> = [];
  const addPlannedCount = (
    itemId: string,
    kind: PhotoPileAppliedCountKind,
    quantity: number,
  ) => {
    if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > MAX_PHOTO_PIN_QUANTITY) {
      throw new Error("Applying these pins would put the saved count outside 0 to 1,000,000.");
    }
    if (quantity !== (currentCounts.get(`${itemId}:${kind}`) ?? 0)) {
      plan.push({ itemId, kind, quantity });
    }
  };
  for (const itemId of itemIds) {
    const nextQuantity = nextByItem.get(itemId) ?? 0;
    const previousQuantity = previousByItem.get(itemId) ?? 0;
    if (previousQuantity > 0 && !previousKind) {
      throw new Error("The saved photo-count category is missing.");
    }
    if (previousQuantity > 0 && previousKind !== targetKind) {
      const oldCurrent = currentCounts.get(`${itemId}:${previousKind}`) ?? 0;
      addPlannedCount(itemId, previousKind!, oldCurrent - previousQuantity);
      const newCurrent = currentCounts.get(`${itemId}:${targetKind}`) ?? 0;
      addPlannedCount(itemId, targetKind, newCurrent + nextQuantity);
    } else {
      const current = currentCounts.get(`${itemId}:${targetKind}`) ?? 0;
      addPlannedCount(itemId, targetKind, current + nextQuantity - previousQuantity);
    }
  }
  return plan;
}
