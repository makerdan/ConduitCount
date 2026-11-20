export const privatePhotoUploadPath =
  /^\/objects\/(uploads|photo-set-images)\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const savedPrefix = "/objects/photo-set-images/";

export function isPhotoSetImagePath(path: string): boolean {
  return path.startsWith(savedPrefix) && privatePhotoUploadPath.test(path);
}

export function photoSetImagePath(id: string): string {
  return savedPrefix + id;
}

export function photoSetStagingPath(path: string): string {
  if (!isPhotoSetImagePath(path)) throw new Error("Invalid photo set image path");
  return "/objects/photo-set-staging/" + path.slice(savedPrefix.length);
}
