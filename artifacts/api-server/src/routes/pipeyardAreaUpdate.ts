export type SessionAreaLocation = {
  id: string;
  name: string;
  kind: string;
  position: number;
};

export type CountAreaKind = "area" | "overstock" | "damaged";

export function canWriteLegacyPrimaryLine(locations: SessionAreaLocation[]): boolean {
  return !locations.some((location) => location.kind === "primary");
}

export type CountAreaUpdatePlan =
  | {
      ok: true;
      renamedAreas: Array<{ id: string; name: string; kind: CountAreaKind; position: number }>;
      addedAreas: Array<{ name: string; kind: CountAreaKind; position: number }>;
      primaryLocationId: string | null;
      primaryPosition: number;
    }
  | { ok: false; status: 400 | 409; error: string };

export function planCountAreaUpdate(
  locations: SessionAreaLocation[],
  requestedNames: string[],
  requestedAreaOrder?: Array<string | null>,
  requestedAreaKinds?: CountAreaKind[],
): CountAreaUpdatePlan {
  const areaNames = requestedNames.map((name) => name.trim());
  if (
    areaNames.length > 20 ||
    areaNames.some((name) => !name || name.length > 80) ||
    new Set(areaNames.map((name) => name.toLocaleLowerCase())).size !== areaNames.length
  ) {
    return {
      ok: false,
      status: 400,
      error: "Area names must be distinct, non-empty, and no longer than 80 characters",
    };
  }

  const validAreaKinds = new Set<CountAreaKind>(["area", "overstock", "damaged"]);
  const areas = locations.filter((location) => validAreaKinds.has(location.kind as CountAreaKind));
  const primary = locations.find((location) => location.kind === "primary");
  if (
    locations.length !== areas.length + (primary ? 1 : 0) ||
    areaNames.length < areas.length
  ) {
    return {
      ok: false,
      status: 409,
      error: "This session's location list cannot be changed",
    };
  }
  if (
    requestedAreaKinds !== undefined &&
    (requestedAreaKinds.length !== areaNames.length ||
      requestedAreaKinds.some((kind) => !validAreaKinds.has(kind)))
  ) {
    return {
      ok: false,
      status: 400,
      error: "Each area must use a supported area type",
    };
  }

  const appendedNewAreas = Array.from(
    { length: areaNames.length - areas.length },
    () => null,
  );
  const areaOrder = requestedAreaOrder === undefined
    ? [...areas.map((area) => area.id), ...appendedNewAreas]
    : requestedAreaOrder.length === areas.length &&
        requestedAreaOrder.every((id) => id !== null) &&
        areaNames.length > areas.length
      ? [...requestedAreaOrder, ...appendedNewAreas]
      : requestedAreaOrder;
  const areaIds = new Set(areas.map((area) => area.id));
  if (
    areaOrder.length !== areaNames.length ||
    areaOrder.filter((id) => id !== null).length !== areas.length ||
    areaOrder.filter((id) => id === null).length !== areaNames.length - areas.length ||
    new Set(areaOrder.filter((id): id is string => id !== null)).size !== areas.length ||
    areaOrder.some((id) => id !== null && !areaIds.has(id))
  ) {
    return {
      ok: false,
      status: 400,
      error: "Area order must include each existing area exactly once and mark each new area",
    };
  }

  const areaById = new Map(areas.map((area) => [area.id, area]));
  if (requestedAreaKinds?.some((kind, index) => {
    const id = areaOrder[index];
    return id !== null && areaById.get(id)?.kind !== kind;
  })) {
    return {
      ok: false,
      status: 400,
      error: "Existing area types cannot be changed",
    };
  }
  if (areaOrder.some((id, index) => {
    const area = id === null ? undefined : areaById.get(id);
    if (area?.kind === "overstock" || area?.kind === "damaged") {
      return areaNames[index] !== area.name;
    }
    if (id !== null || requestedAreaKinds === undefined) return false;
    const kind = requestedAreaKinds[index];
    return kind === "overstock"
      ? !/^Overstock #[1-9]\d*$/.test(areaNames[index])
      : kind === "damaged"
        ? !/^Damaged #[1-9]\d*$/.test(areaNames[index])
        : false;
  })) {
    return {
      ok: false,
      status: 400,
      error: "Numbered area labels must match their type and remain unchanged",
    };
  }

  return {
    ok: true,
    renamedAreas: areaOrder.flatMap((id, position) =>
      id === null
        ? []
        : [{
            id,
            name: areaNames[position],
            kind: areaById.get(id)!.kind as CountAreaKind,
            position,
          }],
    ),
    addedAreas: areaOrder.flatMap((id, position) =>
      id !== null
        ? []
        : [{
            name: areaNames[position],
            kind: requestedAreaKinds?.[position] ?? "area",
            position,
          }],
    ),
    primaryLocationId: primary?.id ?? null,
    primaryPosition: areaNames.length,
  };
}
