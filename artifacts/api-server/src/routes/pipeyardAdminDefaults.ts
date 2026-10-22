import {
  importSuppliedCatalogForUser,
  type SuppliedCatalogInsertIfMissing,
} from "../data/suppliedCatalog";

type CatalogScope = {
  userId: string;
  workspaceId: string | null;
};

type SeedAdminCatalogDefaultsInput = {
  actorId: string;
  scope: CatalogScope;
  isAdministrator: (userId: string) => Promise<boolean>;
  insertIfMissing: SuppliedCatalogInsertIfMissing;
};

export async function seedAdminCatalogDefaultsOnOwnCatalog({
  actorId,
  scope,
  isAdministrator,
  insertIfMissing,
}: SeedAdminCatalogDefaultsInput) {
  if (scope.workspaceId !== null || scope.userId !== actorId) return null;
  if (!(await isAdministrator(actorId))) return null;

  return importSuppliedCatalogForUser(actorId, insertIfMissing);
}
