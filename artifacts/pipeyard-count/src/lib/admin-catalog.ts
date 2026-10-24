export type AdminCatalogSearchItem = {
  vendor: string;
  sku: string;
  description: string;
  expandedDescription?: string | null;
};

export function filterAdminCatalogItems<T extends AdminCatalogSearchItem>(items: T[], query: string): T[] {
  const normalized = query.toLowerCase();
  return items.filter(item =>
    `${item.vendor} ${item.sku} ${item.description} ${item.expandedDescription ?? ''}`
      .toLowerCase()
      .includes(normalized),
  );
}
