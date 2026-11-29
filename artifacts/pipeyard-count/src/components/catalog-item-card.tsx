import { useId, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Package, Trash2 } from 'lucide-react';
import type { CatalogItem } from '@workspace/api-client-react';
import { CatalogBundleDetails } from './catalog-bundle-details';
import { catalogCardDescription } from '@/lib/supplied-catalog';

type CatalogItemCardProps = {
  item: CatalogItem;
  imageUrl: (path: string) => string;
  onEdit: (item: CatalogItem) => void;
  onDelete: (item: CatalogItem) => void;
  reorder?: { moveUp: () => void; moveDown: () => void; canMoveUp: boolean; canMoveDown: boolean };
};

export function CatalogItemCard({
  item,
  imageUrl,
  onEdit,
  onDelete,
  reorder,
}: CatalogItemCardProps) {
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const detailsId = `catalog-item-details-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const { title, schedule } = catalogCardDescription(item.description);
  const descriptionBullets = (item.expandedDescription ?? '')
    .split(/\r?\n+/)
    .flatMap((line) =>
      line
        .trim()
        .replace(/^(?:[-*•]\s*)+/, '')
        .split(/(?<=[.!?])\s+(?=[A-Z“"'(])/u),
    )
    .map((bullet) => bullet.trim())
    .filter(Boolean);
  const liftSizeSummary = item.liftSizes
    .map((size) => `${new Intl.NumberFormat('en-US').format(size * item.unitLength)} ft`)
    .join(', ');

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
            <h3 className="text-[1.640625rem] font-bold leading-tight text-[#58635d] [overflow-wrap:anywhere]">
              {descriptionBullets.length > 0 ? (
                <button
                  type="button"
                  aria-expanded={detailsExpanded}
                  aria-controls={detailsId}
                  onClick={() => setDetailsExpanded((expanded) => !expanded)}
                  className="inline-flex min-h-11 max-w-full items-center gap-1 text-left underline decoration-[#b8c3b6] underline-offset-2 hover:text-[#315e45] focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315e45]"
                  data-testid={`button-item-description-${item.id}`}
                >
                  <span className="min-w-0">{title}</span>
                  <ChevronDown
                    size={15}
                    aria-hidden="true"
                    className={`shrink-0 transition-transform ${detailsExpanded ? 'rotate-180' : ''}`}
                  />
                </button>
              ) : title}
            </h3>
            <p
              className="mt-1 text-sm font-semibold [overflow-wrap:anywhere]"
              data-testid={`text-item-identifier-${item.id}`}
            >
              {`${item.sku} -${item.vendor}`}
            </p>
            {descriptionBullets.length > 0 && (
              <ul
                id={detailsId}
                aria-label={`Expanded details for ${item.vendor} ${item.sku}`}
                hidden={!detailsExpanded}
                className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5 text-[#7d857e]"
                data-testid={`catalog-expanded-description-${item.id}`}
              >
                {descriptionBullets.map((bullet, index) => (
                  <li key={`${index}-${bullet}`}>{bullet}</li>
                ))}
              </ul>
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
            <span className="block text-[#7d857e]">Vendor lift sizes (ft per lift)</span>
            <span
              className="mono mt-1 inline-block font-semibold"
              data-testid={`lift-sizes-summary-${item.id}`}
            >
              {item.liftSizes.length ? liftSizeSummary : 'Not set'}
            </span>
          </div>
          {schedule && (
            <div>
              <span className="block text-[#7d857e]">Conduit schedule</span>
              <span className="mt-1 inline-block font-semibold">Schedule {schedule}</span>
            </div>
          )}
          <CatalogBundleDetails item={item}/>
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
        <div className="flex shrink-0 flex-wrap gap-2">
          {reorder && <>
            <button
              type="button"
              onClick={reorder.moveUp}
              disabled={!reorder.canMoveUp}
              aria-label={`Move ${item.vendor} ${item.sku} up`}
              className="min-h-10 min-w-10 rounded-lg border border-[#d8d6cc] p-2 hover:bg-[#f0efe8] disabled:opacity-40"
              data-testid={`button-move-item-up-${item.id}`}
            ><ArrowUp size={16}/></button>
            <button
              type="button"
              onClick={reorder.moveDown}
              disabled={!reorder.canMoveDown}
              aria-label={`Move ${item.vendor} ${item.sku} down`}
              className="min-h-10 min-w-10 rounded-lg border border-[#d8d6cc] p-2 hover:bg-[#f0efe8] disabled:opacity-40"
              data-testid={`button-move-item-down-${item.id}`}
            ><ArrowDown size={16}/></button>
          </>}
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
