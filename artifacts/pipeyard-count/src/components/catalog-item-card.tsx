import { Package, Trash2 } from 'lucide-react';
import type { CatalogItem } from '@workspace/api-client-react';

type CatalogItemCardProps = {
  item: CatalogItem;
  imageUrl: (path: string) => string;
  onEdit: (item: CatalogItem) => void;
  onDelete: (item: CatalogItem) => void;
};

export function CatalogItemCard({
  item,
  imageUrl,
  onEdit,
  onDelete,
}: CatalogItemCardProps) {
  return (
    <article
      className="rounded-xl border border-[#dedbd1] bg-[#fbfaf6] p-4 shadow-[0_2px_10px_#24332d08] sm:p-5"
      data-testid={`card-item-${item.id}`}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="flex min-w-0 flex-1 gap-4">
          {item.images[0] ? (
            <img
              src={imageUrl(item.images[0])}
              alt={`${item.vendor} ${item.sku}`}
              className="h-[76px] w-[90px] shrink-0 rounded-lg border border-[#e1ded4] object-cover"
            />
          ) : (
            <div className="flex h-[76px] w-[90px] shrink-0 items-center justify-center rounded-lg bg-[#e9e9df] text-[#7f8d81]">
              <Package size={25} />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-bold">{item.vendor}</h3>
              <span className="mono rounded bg-[#ecebe4] px-2 py-1 text-[11px] font-semibold">
                {item.sku}
              </span>
            </div>
            <p className="mt-1 text-sm text-[#58635d]">{item.description}</p>
            {item.expandedDescription && (
              <p className="mt-1 text-xs leading-5 text-[#7d857e]">
                {item.expandedDescription}
              </p>
            )}
          </div>
        </div>
        <div className="min-w-0 grid grid-cols-2 gap-x-5 gap-y-2 border-y border-[#ebe8df] py-3 text-xs sm:flex-1 sm:border-y-0 sm:border-l sm:py-1 sm:pl-5">
          <div>
            <span className="block text-[#7d857e]">Length</span>
            <span className="mono mt-1 inline-block font-semibold">
              {item.unitLength} ft
            </span>
          </div>
          <div>
            <span className="block text-[#7d857e]">Vendor lift sizes</span>
            <span className="mono mt-1 inline-block font-semibold">
              {item.liftSizes.length ? item.liftSizes.join(', ') : 'Not set'}
            </span>
          </div>
          {item.liftSizes.length > 0 && (
            <div
              className="col-span-2 rounded-md bg-[#f1f3eb] p-2"
              data-testid={`lift-basis-${item.id}`}
            >
              <span className="block font-semibold text-[#526458]">
                Supplier lift-sheet basis
              </span>
              <span className="mt-1 block text-[#44524b]">
                Listed footage ÷ {item.unitLength} ft stock = pieces per lift.
              </span>
              <span className="mt-1 block text-[#44524b]">
                {item.liftSizes
                  .map(
                    (size) =>
                      `${size} pcs × ${item.unitLength} ft = ${size * item.unitLength} ft per lift`,
                  )
                  .join(' · ')}
              </span>
            </div>
          )}
          {item.idNotes && (
            <div className="col-span-2">
              <span className="block text-[#7d857e]">ID notes</span>
              <span className="mt-1 inline-block max-w-xs text-[#44524b]">
                {item.idNotes}
              </span>
            </div>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            onClick={() => onEdit(item)}
            className="rounded-lg border border-[#d8d6cc] px-3 py-2 text-xs font-bold hover:bg-[#f0efe8]"
            data-testid={`button-edit-item-${item.id}`}
          >
            Edit
          </button>
          <button
            onClick={() => onDelete(item)}
            aria-label={`Delete ${item.vendor} ${item.sku}`}
            className="rounded-lg border border-[#e5c9c2] px-3 py-2 text-[#963e33] hover:bg-[#fbefec]"
            data-testid={`button-delete-item-${item.id}`}
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>
    </article>
  );
}
