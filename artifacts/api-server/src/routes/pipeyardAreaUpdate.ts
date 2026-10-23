export type SessionAreaLocation = {
  id: string;
  name: string;
  kind: string;
  position: number;
};

export type CountAreaUpdatePlan =
  | {
      ok: true;
      renamedAreas: Array<{ id: string; name: string; position: number }>;
      addedAreas: Array<{ name: string; position: number }>;
      primaryLocationId: string | null;
      primaryPosition: number;
    }
  | { ok: false; status: 400 | 409; error: string };

export function planCountAreaUpdate(
  locations: SessionAreaLocation[],
  requestedNames: string[],
  requestedAreaOrder?: Array<string | null>,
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

  const areas = locations.filter((location) => location.kind === "area");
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

  return {
    ok: true,
    renamedAreas: areaOrder.flatMap((id, position) =>
      id === null ? [] : [{ id, name: areaNames[position], position }],
    ),
    addedAreas: areaOrder.flatMap((id, position) =>
      id !== null ? [] : [{ name: areaNames[position], position }],
    ),
    primaryLocationId: primary?.id ?? null,
    primaryPosition: areaNames.length,
  };
}
