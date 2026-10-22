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
      addedAreaNames: string[];
      primaryLocationId: string | null;
      primaryPosition: number;
    }
  | { ok: false; status: 400 | 409; error: string };

export function planCountAreaUpdate(
  locations: SessionAreaLocation[],
  requestedNames: string[],
  requestedAreaOrder?: string[],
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

  const areaOrder = requestedAreaOrder ?? areas.map((area) => area.id);
  const areaIds = new Set(areas.map((area) => area.id));
  if (
    areaOrder.length !== areas.length ||
    new Set(areaOrder).size !== areaOrder.length ||
    areaOrder.some((id) => !areaIds.has(id))
  ) {
    return {
      ok: false,
      status: 400,
      error: "Area order must include each existing area exactly once",
    };
  }

  return {
    ok: true,
    renamedAreas: areaOrder.map((id, index) => ({
      id,
      name: areaNames[index],
      position: index,
    })),
    addedAreaNames: areaNames.slice(areas.length),
    primaryLocationId: primary?.id ?? null,
    primaryPosition: areaNames.length,
  };
}
