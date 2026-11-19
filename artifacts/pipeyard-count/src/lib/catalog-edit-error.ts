import { ApiError, type CatalogItemInput } from '@workspace/api-client-react';
import { bundleSizeError } from './catalog-bundles';

const fieldCorrections = {
  vendor: 'Enter a vendor name up to 20 characters.',
  sku: 'Enter a SKU up to 100 characters.',
  description: 'Enter a description up to 1,000 characters.',
  expandedDescription: 'Shorten the expanded description to 2,000 characters or fewer.',
  unitLength: 'Choose a stock length of 10, 16, or 20 feet.',
  bundleSize: bundleSizeError,
  liftSizes: 'Use whole numbers from 1 to 10,000 for vendor lift sizes.',
  idNotes: 'Shorten ID Notes to 5,000 characters or fewer.',
  images: 'Keep up to 12 item photos. Remove and re-add any photo that cannot be saved.',
} satisfies Record<keyof CatalogItemInput, string>;

export function catalogEditError(error: unknown): string {
  const fallback = 'Could not save this item. Please try again.';
  if (!(error instanceof ApiError) || !error.data || typeof error.data !== 'object') return fallback;
  const data = error.data as Record<string, unknown>;
  if (error.status === 400 && data.error === 'Invalid catalog item fields' && Array.isArray(data.invalidFields)) {
    const corrections = [...new Set(data.invalidFields)].flatMap(field =>
      typeof field === 'string' && Object.hasOwn(fieldCorrections, field)
        ? [fieldCorrections[field as keyof typeof fieldCorrections]]
        : [],
    );
    if (corrections.length) return `Item not saved. ${corrections.join(' ')}`;
  }
  if (error.status === 403 && data.error === 'One or more images are not owned by you') {
    return 'Item not saved. One or more item photos cannot be saved in this Yard. Remove or re-upload the affected photos, then try again.';
  }
  if (error.status === 404 && data.error === 'Catalog item not found') {
    return 'This item is no longer available. Copy any edits you want to keep, then close the editor and reload the catalog.';
  }
  return fallback;
}
