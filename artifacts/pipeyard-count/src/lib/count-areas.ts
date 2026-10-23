export type CountLocationKind = 'area' | 'primary' | 'overstock' | 'damaged';
export type CountMode = 'guided' | 'area';

export type CountLocationLike = {
  id: string | null;
  name: string;
  kind: CountLocationKind;
  position: number;
};

const locationPriority: Record<CountLocationKind, number> = {
  primary: 0,
  overstock: 1,
  damaged: 2,
  area: 3,
};

export function orderCountLocations<T extends CountLocationLike>(locations: T[]): T[] {
  const numberSuffix = (name: string) => Number(/#([1-9]\d*)$/.exec(name)?.[1] ?? Number.MAX_SAFE_INTEGER);
  return [...locations].sort((left, right) => {
    const kindOrder = locationPriority[left.kind] - locationPriority[right.kind];
    if (kindOrder) return kindOrder;
    if (left.kind === 'overstock' || left.kind === 'damaged') {
      return numberSuffix(left.name) - numberSuffix(right.name) || left.position - right.position;
    }
    return left.position - right.position;
  });
}

export function canMoveToCountLocation(
  locations: CountLocationLike[],
  currentId: string | null,
  nextId: string | null,
  mode: CountMode,
): boolean {
  if (mode === 'area') return locations.some(location => location.id === nextId);
  const currentIndex = locations.findIndex(location => location.id === currentId);
  const nextIndex = locations.findIndex(location => location.id === nextId);
  return nextIndex >= 0 && (currentIndex < 0 || nextIndex <= currentIndex + 1);
}

export function countDraftKey(sessionId: string, locationId: string | null, itemId: string): string {
  return `${sessionId}:${locationId ?? 'legacy-primary'}:${itemId}`;
}

export function countLocationItemKey(locationId: string | null, itemId: string): string {
  return `${locationId ?? 'legacy-primary'}:${itemId}`;
}

export function nextNumberedAreaName(kind: 'overstock' | 'damaged', locations: CountLocationLike[]): string {
  const prefix = kind === 'overstock' ? 'Overstock' : 'Damaged';
  const used = new Set(
    locations
      .map(location => location.name),
  );
  let number = 1;
  while (used.has(`${prefix} #${number}`)) number += 1;
  return `${prefix} #${number}`;
}
