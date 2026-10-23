import type { CatalogItem } from '@workspace/api-client-react';
import { CatalogItemCard } from '@/components/catalog-item-card';
import { groupCatalogItemsByType } from '@/lib/supplied-catalog';

type CatalogItemGroupsProps = {
  items: CatalogItem[];
  imageUrl: (path: string) => string;
  onEdit: (item: CatalogItem) => void;
  onDelete: (item: CatalogItem) => void;
};

function groupId(type: string) {
  return type.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function CatalogItemGroups({ items, imageUrl, onEdit, onDelete }: CatalogItemGroupsProps) {
  const groups = groupCatalogItemsByType(items);
  return <div className="space-y-7" data-testid="catalog-item-groups">
    {groups.map(group => <section key={group.type} aria-labelledby={`catalog-group-title-${groupId(group.type)}`} data-testid={`catalog-group-${groupId(group.type)}`}>
      <h2 id={`catalog-group-title-${groupId(group.type)}`} className="brand mb-3 border-b border-[#d8d6cc] pb-2 text-lg font-bold text-[#35443b]">
        {group.type}
      </h2>
      <div className="space-y-3">
        {group.items.map(item => <CatalogItemCard key={item.id} item={item} imageUrl={imageUrl} onEdit={onEdit} onDelete={onDelete}/>)}
      </div>
    </section>)}
  </div>;
}
