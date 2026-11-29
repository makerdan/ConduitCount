import { ArrowDown, ArrowUp, ChevronDown } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CatalogItem, CatalogLayout, CatalogLayoutSortMode } from '@workspace/api-client-react';
import { CatalogItemCard } from '@/components/catalog-item-card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { buildCatalogGroups } from '@/lib/catalog-layout';

type CatalogItemGroupsProps = {
  items: CatalogItem[];
  layout: CatalogLayout;
  query: string;
  layoutDisabled: boolean;
  imageUrl: (path: string) => string;
  onEdit: (item: CatalogItem) => void;
  onDelete: (item: CatalogItem) => void;
  onGroupModeChange: (mode: CatalogLayoutSortMode) => void;
  onItemModeChange: (groupId: string, mode: CatalogLayoutSortMode) => void;
  onMoveGroup: (groupId: string, direction: -1 | 1) => void;
  onMoveItem: (groupId: string, itemId: string, direction: -1 | 1) => void;
  expandedGroupIds: ReadonlySet<string>;
  groupPreferenceStatus: Record<string, { state: 'saving' | 'error'; expanded: boolean } | undefined>;
  onToggleGroup: (groupId: string, expanded: boolean, searchOnly: boolean) => void;
  onRetryGroupPreference: (groupId: string) => void;
};

const modeOptions: Array<{ value: CatalogLayoutSortMode; label: string }> = [
  { value: 'default', label: 'Default' },
  { value: 'alphabetical', label: 'Alphabetical (A–Z)' },
  { value: 'custom', label: 'Custom' },
];

function groupSlug(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function layoutGroupDomId(id: string, type: string) {
  return id.startsWith('auto:') ? groupSlug(type) : `custom-${id}`;
}

function SortSelect({
  label,
  value,
  disabled,
  onChange,
  testId,
}: {
  label: string;
  value: CatalogLayoutSortMode;
  disabled: boolean;
  onChange: (mode: CatalogLayoutSortMode) => void;
  testId: string;
}) {
  return <label className="flex min-h-10 items-center gap-2 text-sm text-[#35443b]">
    <span className="font-medium">{label}</span>
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value as CatalogLayoutSortMode)}
      className="min-h-10 rounded-lg border border-[#d8d6cc] bg-white px-3 py-2"
      data-testid={testId}
    >
      {modeOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </label>;
}

export function CatalogItemGroups({
  items,
  layout,
  query,
  layoutDisabled,
  imageUrl,
  onEdit,
  onDelete,
  onGroupModeChange,
  onItemModeChange,
  onMoveGroup,
  onMoveItem,
  expandedGroupIds,
  groupPreferenceStatus,
  onToggleGroup,
  onRetryGroupPreference,
}: CatalogItemGroupsProps) {
  const groups = buildCatalogGroups(items, layout, query);
  const isFiltering = !!query.trim();
  const [searchOverrides, setSearchOverrides] = useState<Record<string, boolean>>({});
  useEffect(() => setSearchOverrides({}), [query]);
  return <div className="space-y-7" data-testid="catalog-item-groups">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#d8d6cc] bg-[#f4f2e9] p-3">
      <SortSelect
        label="Group order"
        value={layout.groupOrderMode}
        disabled={layoutDisabled}
        onChange={onGroupModeChange}
        testId="catalog-group-order-mode"
      />
    </div>

    {groups.map((group, groupIndex) => {
      const domId = layoutGroupDomId(group.id, group.type);
      const itemOrder = layout.itemOrders.find((order) => order.groupId === group.id);
      const expanded = isFiltering
        ? searchOverrides[group.id] ?? true
        : expandedGroupIds.has(group.id);
      const preferenceStatus = groupPreferenceStatus[group.id];
      const contentId = `catalog-group-content-${domId}`;
      return <Collapsible
        key={group.id}
        open={expanded}
        onOpenChange={(open) => {
          if (isFiltering) setSearchOverrides((current) => ({ ...current, [group.id]: open }));
          onToggleGroup(group.id, open, isFiltering);
        }}
      >
        <section
          aria-labelledby={`catalog-group-title-${domId}`}
          data-testid={`catalog-group-${group.id.startsWith('auto:') ? groupSlug(group.type) : `custom-${group.id}`}`}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-[#d8d6cc] pb-2">
            <h2 id={`catalog-group-title-${domId}`} className="brand text-lg font-bold text-[#35443b]">
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  aria-controls={contentId}
                  className="inline-flex min-h-10 items-center gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315e45] focus-visible:ring-offset-2"
                  data-testid={`button-toggle-catalog-group-${domId}`}
                >
                  <span>{group.type}</span>
                  <ChevronDown
                    size={17}
                    aria-hidden="true"
                    className={`shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`}
                  />
                </button>
              </CollapsibleTrigger>
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <SortSelect
                label={`${group.type} item order`}
                value={itemOrder?.mode ?? 'default'}
                disabled={layoutDisabled}
                onChange={(mode) => onItemModeChange(group.id, mode)}
                testId={`catalog-item-order-mode-${domId}`}
              />
              {layout.groupOrderMode === 'custom' && <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => onMoveGroup(group.id, -1)}
                  disabled={layoutDisabled || isFiltering || groupIndex === 0}
                  aria-label={`Move ${group.type} group up`}
                  title={isFiltering ? 'Clear search to reorder the full list' : undefined}
                  className="min-h-10 min-w-10 rounded-lg border border-[#d8d6cc] bg-white p-2 disabled:opacity-40"
                  data-testid={`button-move-group-up-${domId}`}
                ><ArrowUp size={16}/></button>
                <button
                  type="button"
                  onClick={() => onMoveGroup(group.id, 1)}
                  disabled={layoutDisabled || isFiltering || groupIndex === groups.length - 1}
                  aria-label={`Move ${group.type} group down`}
                  title={isFiltering ? 'Clear search to reorder the full list' : undefined}
                  className="min-h-10 min-w-10 rounded-lg border border-[#d8d6cc] bg-white p-2 disabled:opacity-40"
                  data-testid={`button-move-group-down-${domId}`}
                ><ArrowDown size={16}/></button>
              </div>}
              {preferenceStatus?.state === 'saving' && <span
                role="status"
                className="text-xs text-[#69736d]"
                data-testid={`status-group-preference-${domId}`}
              >Saving view…</span>}
            </div>
          </div>
          {preferenceStatus?.state === 'error' && <p
            role="alert"
            className="mb-3 flex flex-wrap items-center gap-2 text-sm text-[#9b3d33]"
            data-testid={`error-group-preference-${domId}`}
          >
            <span>Your choice for {group.type} was not saved.</span>
            <button
              type="button"
              className="font-semibold underline"
              onClick={() => onRetryGroupPreference(group.id)}
              data-testid={`button-retry-group-preference-${domId}`}
            >Retry save</button>
          </p>}
          <CollapsibleContent forceMount hidden={!expanded} id={contentId} className="space-y-3">
            {group.items.map((item, index) => <CatalogItemCard
              key={item.id}
              item={item}
              imageUrl={imageUrl}
              onEdit={onEdit}
              onDelete={onDelete}
              reorder={itemOrder?.mode === 'custom' ? {
                moveUp: () => onMoveItem(group.id, item.id, -1),
                moveDown: () => onMoveItem(group.id, item.id, 1),
                canMoveUp: index > 0 && !isFiltering && !layoutDisabled,
                canMoveDown: index < group.items.length - 1 && !isFiltering && !layoutDisabled,
              } : undefined}
            />)}
          </CollapsibleContent>
        </section>
      </Collapsible>;
    })}
  </div>;
}
