import type { CatalogItem, CatalogLayout, CatalogLayoutSortMode } from "@workspace/api-client-react";
import {
  catalogTypeOrder,
  compareCatalogItemNames,
  compareCatalogItems,
  filterCatalogItems,
  groupCatalogItemsByType,
  type CatalogItemGroup,
} from "./supplied-catalog";

export const AUTOMATIC_GROUP = "automatic";
export const CREATE_GROUP = "__create_group__";
export const automaticCatalogGroupId = (name: string) => `auto:${name}`;

export type DisplayCatalogGroup = CatalogItemGroup<CatalogItem> & { id: string };

export const emptyCatalogLayout: CatalogLayout = {
  groups: [],
  assignments: [],
  groupOrderMode: "default",
  groupOrder: [],
  itemOrders: [],
};

function compareGroupFallback(left: DisplayCatalogGroup, right: DisplayCatalogGroup) {
  const leftIndex = catalogTypeOrder.indexOf(left.type);
  const rightIndex = catalogTypeOrder.indexOf(right.type);
  if (leftIndex >= 0 || rightIndex >= 0) {
    if (leftIndex < 0) return 1;
    if (rightIndex < 0) return -1;
    if (leftIndex !== rightIndex) return leftIndex - rightIndex;
  }
  return left.type.localeCompare(right.type, "en", { sensitivity: "base" })
    || left.type.localeCompare(right.type, "en")
    || left.id.localeCompare(right.id);
}

function sortByMode<T>(
  mode: CatalogLayoutSortMode,
  customOrder: string[],
  values: T[],
  idOf: (value: T) => string,
  defaultCompare: (left: T, right: T) => number,
  alphabeticalCompare: (left: T, right: T) => number,
) {
  if (mode === "alphabetical") return [...values].sort(alphabeticalCompare);
  if (mode === "custom") {
    const ranks = new Map(customOrder.map((id, index) => [id, index]));
    return [...values].sort((left, right) =>
      (ranks.get(idOf(left)) ?? Number.MAX_SAFE_INTEGER)
        - (ranks.get(idOf(right)) ?? Number.MAX_SAFE_INTEGER)
      || defaultCompare(left, right));
  }
  return [...values].sort(defaultCompare);
}

export function buildCatalogGroups(
  items: CatalogItem[],
  layout: CatalogLayout,
  search = "",
): DisplayCatalogGroup[] {
  const automatic = groupCatalogItemsByType(items);
  const groups = new Map<string, DisplayCatalogGroup>();
  for (const group of automatic) {
    const id = automaticCatalogGroupId(group.type);
    groups.set(id, { ...group, id, items: [] });
  }
  for (const group of layout.groups) {
    groups.set(group.id, { id: group.id, type: group.name, items: [] });
  }
  const automaticTypeByItem = new Map<string, string>();
  for (const group of automatic) {
    for (const item of group.items) automaticTypeByItem.set(item.id, group.type);
  }

  const assignmentByItem = new Map(
    layout.assignments
      .filter((assignment) => assignment.groupId !== null)
      .map((assignment) => [assignment.itemId, assignment.groupId as string]),
  );
  for (const item of items) {
    const automaticType = automaticTypeByItem.get(item.id);
    if (!automaticType) continue;
    const customGroupId = assignmentByItem.get(item.id);
    const target = customGroupId && groups.has(customGroupId)
      ? groups.get(customGroupId)!
      : groups.get(automaticCatalogGroupId(automaticType))!;
    target.items.push(item);
  }

  const itemOrderByGroup = new Map(layout.itemOrders.map((order) => [order.groupId, order]));
  for (const group of groups.values()) {
    const idOf = (item: CatalogItem) => item.id;
    const defaultCompare = (left: CatalogItem, right: CatalogItem) =>
      compareCatalogItems(left, right, group.type);
    const itemOrder = itemOrderByGroup.get(group.id);
    group.items = sortByMode(
      itemOrder?.mode ?? "default",
      itemOrder?.itemIds ?? [],
      group.items,
      idOf,
      defaultCompare,
      compareCatalogItemNames,
    );
  }

  const orderMode = layout.groupOrderMode;
  const sortedGroups = sortByMode(
    orderMode,
    layout.groupOrder,
    [...groups.values()],
    (group) => group.id,
    compareGroupFallback,
    (left, right) => left.type.localeCompare(right.type, "en", { sensitivity: "base" })
      || left.type.localeCompare(right.type, "en")
      || left.id.localeCompare(right.id),
  );
  const filtered = search.trim()
    ? sortedGroups.map((group) => ({
        ...group,
        items: filterCatalogItems(group.items, search),
      })).filter((group) => group.items.length > 0)
    : sortedGroups;
  return filtered;
}

export function reorderIds(ids: string[], itemId: string, direction: -1 | 1) {
  const currentIndex = ids.indexOf(itemId);
  const nextIndex = currentIndex + direction;
  if (currentIndex < 0 || nextIndex < 0 || nextIndex >= ids.length) return ids;
  const next = [...ids];
  [next[currentIndex], next[nextIndex]] = [next[nextIndex], next[currentIndex]];
  return next;
}
