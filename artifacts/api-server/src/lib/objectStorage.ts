import { randomUUID } from 'crypto';
import { Readable } from 'stream';
import { pipeline } from 'node:stream/promises';
import { File, Storage } from '@google-cloud/storage';
import { yardMapStagingDir, yardMapStagingPath, yardMapUploadTimeoutMs } from './yardMapStaging';
import { isPhotoSetImagePath, photoSetImagePath, photoSetStagingPath, privatePhotoUploadPath } from './photoSetPaths';

import {
  canAccessObject,
  getObjectAclPolicy,
  ObjectAclPolicy,
  ObjectPermission,
  setObjectAclPolicy,
} from './objectAcl';
import {
  MAX_COUNT_ENTRY_PHOTO_BYTES,
  uploadedImageMatchesContent,
} from './countEntryAttachments';

const REPLIT_SIDECAR_ENDPOINT = 'http://127.0.0.1:1106';

export const objectStorageClient = new Storage({
  credentials: {
    audience: 'replit',
    subject_token_type: 'access_token',
    token_url: `${REPLIT_SIDECAR_ENDPOINT}/token`,
    type: 'external_account',
    credential_source: {
      url: `${REPLIT_SIDECAR_ENDPOINT}/credential`,
      format: {
        type: 'json',
        subject_token_field_name: 'access_token',
      },
    },
    universe_domain: 'googleapis.com',
  },
  projectId: '',
});

export const imageUploadUrlTtlSeconds = 900;

// Same sidecar identity as normal storage, but bounded operations with no
// implicit provider retry. Capture retries and cleanup claims drive recovery.
const photoStorageClient = new Storage({
  authClient: objectStorageClient.authClient,
  projectId: '',
  timeout: 4000,
  retryOptions: { autoRetry: false },
});

export type PhotoUploadGeneration = { generation: string; metageneration: string };
type PhotoUploadVersions = PhotoUploadGeneration | { saved: PhotoUploadGeneration | null; staging: PhotoUploadGeneration | null };

export function stalePhotoUploadGeneration(
  metadata: { generation?: string | number; metageneration?: string | number; timeCreated?: string; updated?: string },
  cutoff: Date,
): PhotoUploadGeneration | "defer" {
  const { generation, metageneration, timeCreated, updated } = metadata;
  if (typeof generation !== "string" || !/^[1-9][0-9]*$/.test(generation) ||
      typeof metageneration !== "string" || !/^[1-9][0-9]*$/.test(metageneration) ||
      !(Math.max(Date.parse(timeCreated ?? ""), Date.parse(updated ?? "")) < cutoff.getTime())) return "defer";
  return { generation, metageneration };
}

export class ObjectNotFoundError extends Error {
  constructor() {
    super('Object not found');
    this.name = 'ObjectNotFoundError';
    Object.setPrototypeOf(this, ObjectNotFoundError.prototype);
  }
}

export class ObjectStorageService {
  constructor() {}

  getPublicObjectSearchPaths(): Array<string> {
    const pathsStr = process.env.PUBLIC_OBJECT_SEARCH_PATHS || '';
    const paths = Array.from(
      new Set(
        pathsStr
          .split(',')
          .map((path) => path.trim())
          .filter((path) => path.length > 0),
      ),
    );
    if (paths.length === 0) {
      throw new Error(
        "PUBLIC_OBJECT_SEARCH_PATHS not set. Create a bucket in 'Object Storage' " +
          'tool and set PUBLIC_OBJECT_SEARCH_PATHS env var (comma-separated paths).',
      );
    }
    return paths;
  }

  getPrivateObjectDir(): string {
    const dir = process.env.PRIVATE_OBJECT_DIR || '';
    if (!dir) {
      throw new Error(
        "PRIVATE_OBJECT_DIR not set. Create a bucket in 'Object Storage' " +
          'tool and set PRIVATE_OBJECT_DIR env var.',
      );
    }
    return dir;
  }

  async searchPublicObject(filePath: string): Promise<File | null> {
    for (const searchPath of this.getPublicObjectSearchPaths()) {
      const fullPath = `${searchPath}/${filePath}`;

      const { bucketName, objectName } = parseObjectPath(fullPath);
      const bucket = objectStorageClient.bucket(bucketName);
      const file = bucket.file(objectName);

      const [exists] = await file.exists();
      if (exists) {
        return file;
      }
    }

    return null;
  }

  async downloadObject(
    file: File,
    cacheTtlSec: number = 3600,
    image?: { size: number; contentType: string },
  ): Promise<Response> {
    const [metadata] = await file.getMetadata();
    if (image) {
      if (metadata.contentEncoding || metadata.contentType !== image.contentType ||
          Number(metadata.size) !== image.size || image.size < 12 ||
          image.size > MAX_COUNT_ENTRY_PHOTO_BYTES) throw new ObjectNotFoundError();
      // Buffer only a bounded image. Validate the bytes actually returned, not
      // a separate header read that could race a replayed staging PUT.
      const chunks: Buffer[] = [];
      let length = 0;
      const stream = file.createReadStream();
      for await (const chunk of stream) {
        const bytes = Buffer.from(chunk);
        length += bytes.length;
        if (length > image.size || length > MAX_COUNT_ENTRY_PHOTO_BYTES) {
          stream.destroy();
          throw new ObjectNotFoundError();
        }
        chunks.push(bytes);
      }
      const bytes = Buffer.concat(chunks);
      if (!uploadedImageMatchesContent(image.size, image.contentType, length, bytes)) {
        throw new ObjectNotFoundError();
      }
      return new Response(new Uint8Array(bytes), { headers: {
        "Content-Type": image.contentType,
        "Content-Length": String(length),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      } });
    }
    const aclPolicy = await getObjectAclPolicy(file);
    const isPublic = aclPolicy?.visibility === 'public';

    const nodeStream = file.createReadStream();
    const webStream = Readable.toWeb(nodeStream) as ReadableStream;

    const headers: Record<string, string> = {
      'Content-Type':
        (metadata.contentType as string) || 'application/octet-stream',
      'Cache-Control': `${isPublic ? 'public' : 'private'}, max-age=${cacheTtlSec}`,
    };
    if (metadata.size) {
      headers['Content-Length'] = String(metadata.size);
    }

    return new Response(webStream, { headers });
  }

  async getObjectEntityUploadURL(): Promise<string> {
    const privateObjectDir = this.getPrivateObjectDir();
    if (!privateObjectDir) {
      throw new Error(
        "PRIVATE_OBJECT_DIR not set. Create a bucket in 'Object Storage' " +
          'tool and set PRIVATE_OBJECT_DIR env var.',
      );
    }

    const objectId = randomUUID();
    const fullPath = `${privateObjectDir}/uploads/${objectId}`;

    const { bucketName, objectName } = parseObjectPath(fullPath);

    return signObjectURL({
      bucketName,
      objectName,
      method: 'PUT',
      ttlSec: imageUploadUrlTtlSeconds,
    });
  }

  async requestPhotoSetImageUpload(): Promise<{ uploadURL: string; objectPath: string }> {
    const objectPath = photoSetImagePath(randomUUID());
    const staging = this.privateObjectLocation(photoSetStagingPath(objectPath));
    const uploadURL = await signObjectURL({ ...staging, method: 'PUT', ttlSec: imageUploadUrlTtlSeconds });
    return { uploadURL, objectPath };
  }

  private privateObjectLocation(objectPath: string) {
    return parseObjectPath(
      `${this.getPrivateObjectDir().replace(/\/+$/, "")}${objectPath.slice("/objects".length)}`,
    );
  }

  private photoCleanupFile(objectPath: string, version?: PhotoUploadGeneration) {
    const { bucketName, objectName } = this.privateObjectLocation(objectPath);
    return photoStorageClient.bucket(bucketName).file(objectName, version ? {
      preconditionOpts: {
        ifGenerationMatch: version.generation,
        ifMetagenerationMatch: version.metageneration,
      },
    } : undefined);
  }

  private async inspectPhotoUpload(objectPath: string, cutoff: Date) {
    try {
      const [metadata] = await this.photoCleanupFile(objectPath).getMetadata();
      return stalePhotoUploadGeneration(metadata, cutoff);
    } catch (error) {
      if ((error as { code?: number }).code === 404) return null;
      throw error;
    }
  }

  async findStalePhotoUpload(objectPath: string, cutoff: Date): Promise<PhotoUploadVersions | "defer" | null> {
    if (!privatePhotoUploadPath.test(objectPath)) throw new Error("Invalid private photo upload path");
    const saved = await this.inspectPhotoUpload(objectPath, cutoff);
    if (!isPhotoSetImagePath(objectPath) || saved === "defer") return saved;
    const staging = await this.inspectPhotoUpload(photoSetStagingPath(objectPath), cutoff);
    if (staging === "defer") return "defer";
    return saved || staging ? { saved, staging } : null;
  }

  private async deletePhotoVersion(objectPath: string, version: PhotoUploadGeneration) {
    try {
      await this.photoCleanupFile(objectPath, version).delete({ ignoreNotFound: true });
      return true;
    } catch (error) {
      if ((error as { code?: number }).code === 412) return false;
      throw error;
    }
  }

  async deletePhotoUploadGeneration(objectPath: string, version: PhotoUploadVersions) {
    if (!privatePhotoUploadPath.test(objectPath)) throw new Error("Invalid private photo upload path");
    if (!isPhotoSetImagePath(objectPath) && "generation" in version) {
      return this.deletePhotoVersion(objectPath, version);
    }
    if (!isPhotoSetImagePath(objectPath) || !("staging" in version)) throw new Error("Invalid photo cleanup version");
    if (version.staging && !(await this.deletePhotoVersion(photoSetStagingPath(objectPath), version.staging))) return false;
    return !version.saved || this.deletePhotoVersion(objectPath, version.saved);
  }

  private yardMapStagingLocation() {
    return parseObjectPath(`${this.getPrivateObjectDir().replace(/\/+$/, "")}/${yardMapStagingDir}/`);
  }

  async writeYardMapStaging(objectPath: string, body: Readable, contentType: string, signal: AbortSignal) {
    if (!yardMapStagingPath.test(objectPath)) throw new Error("Invalid Yard map staging path");
    const { bucketName, objectName: prefix } = this.yardMapStagingLocation();
    const file = objectStorageClient.bucket(bucketName).file(prefix + objectPath.slice(objectPath.lastIndexOf("/") + 1));
    await pipeline(body, file.createWriteStream({
      resumable: false,
      contentType,
      timeout: yardMapUploadTimeoutMs,
      preconditionOpts: { ifGenerationMatch: 0 },
    }), { signal });
  }

  async sweepYardMapStaging(cutoff: Date, pageToken?: string) {
    const { bucketName, objectName: prefix } = this.yardMapStagingLocation();
    // With a fields projection this SDK returns raw metadata, not File handles.
    const [files, next] = await objectStorageClient.bucket(bucketName).getFiles({
      prefix, pageToken, maxResults: 100, autoPaginate: false,
    });
    let failed = 0;
    for (const file of files) {
      if (!file.name.startsWith(prefix) ||
          !yardMapStagingPath.test(`/objects/${yardMapStagingDir}/${file.name.slice(prefix.length)}`)) continue;
      const { generation, timeCreated, updated } = file.metadata;
      if (!generation || !timeCreated || !updated ||
          !(Math.max(Date.parse(timeCreated), Date.parse(updated)) < cutoff.getTime())) continue;
      try {
        await file.delete({ ifGenerationMatch: generation, ignoreNotFound: true });
      } catch (error) {
        // A newer generation is not eligible based on the old listing.
        if ((error as { code?: number }).code !== 412) failed++;
      }
    }
    return { nextPageToken: next?.pageToken, failed };
  }

  async getObjectEntityFile(objectPath: string): Promise<File> {
    if (!objectPath.startsWith('/objects/')) {
      throw new ObjectNotFoundError();
    }

    const parts = objectPath.slice(1).split('/');
    if (parts.length < 2) {
      throw new ObjectNotFoundError();
    }

    const entityId = parts.slice(1).join('/');
    let entityDir = this.getPrivateObjectDir();
    if (!entityDir.endsWith('/')) {
      entityDir = `${entityDir}/`;
    }
    const objectEntityPath = `${entityDir}${entityId}`;
    const { bucketName, objectName } = parseObjectPath(objectEntityPath);
    const bucket = objectStorageClient.bucket(bucketName);
    const objectFile = bucket.file(objectName);
    const [exists] = await objectFile.exists();
    if (!exists) {
      throw new ObjectNotFoundError();
    }
    return objectFile;
  }

  async verifyUploadedImage(
    objectPath: string,
    expectedSize: number,
    expectedContentType: string,
  ): Promise<boolean> {
    try {
      const file = await this.getObjectEntityFile(objectPath);
      const [metadata] = await file.getMetadata();
      const size = Number(metadata.size);
      if (metadata.contentType !== expectedContentType) return false;
      const [header] = await file.download({ start: 0, end: 11 });
      return uploadedImageMatchesContent(expectedSize, expectedContentType, size, header);
    } catch (error) {
      if (error instanceof ObjectNotFoundError) return false;
      throw error;
    }
  }

  async getPhotoSetImagePreview(objectPath: string): Promise<File> {
    return this.getObjectEntityFile(photoSetStagingPath(objectPath));
  }

  // The caller holds the attachable-grant lock until save commits. Only the
  // staging key has a browser grant; the saved key is create-once, including
  // across failed or concurrent save attempts.
  async verifyAndSavePhotoSetImage(path: string, size: number, contentType: string): Promise<boolean> {
    return this.verifyAndSaveImage(photoSetStagingPath(path), path, size, contentType);
  }

  private countEntryImagePath(path: string): string {
    if (!/^\/objects\/uploads\/[a-zA-Z0-9/_-]+$/.test(path) || path.includes("..")) {
      throw new ObjectNotFoundError();
    }
    return path.replace("/objects/uploads/", "/objects/count-entry-images/");
  }

  async getCountEntryImage(path: string): Promise<File> {
    return this.getObjectEntityFile(this.countEntryImagePath(path));
  }

  // Keep the existing logical attachment path/API contract, but resolve saved
  // bytes in a separate namespace that never receives a browser write grant.
  // Also freezes legacy attachments safely on their next save or read.
  async verifyAndSaveCountEntryImage(path: string, size: number, contentType: string): Promise<boolean> {
    return this.verifyAndSaveImage(path, this.countEntryImagePath(path), size, contentType);
  }

  private async verifyAndSaveImage(stagingPath: string, path: string, size: number, contentType: string): Promise<boolean> {
    const { bucketName, objectName } = this.privateObjectLocation(path);
    const staging = this.privateObjectLocation(stagingPath).objectName;
    const bucket = photoStorageClient.bucket(bucketName);
    const destination = bucket.file(objectName);
    const matches = async (file: File, metadata: { size?: string | number; contentType?: string; contentEncoding?: string }) => {
      if (Number(metadata.size) !== size || metadata.contentType !== contentType || metadata.contentEncoding) return false;
      const [header] = await file.download({ start: 0, end: 11 });
      return uploadedImageMatchesContent(size, contentType, Number(metadata.size), header);
    };
    const savedMatches = async () => {
      try {
        const [metadata] = await destination.getMetadata();
        return await matches(destination, metadata);
      } catch (error) {
        if ((error as { code?: number }).code === 404) return null;
        throw error;
      }
    };
    const saved = await savedMatches();
    if (saved !== null) return saved;
    try {
      const source = bucket.file(staging);
      const [metadata] = await source.getMetadata();
      const generation = metadata.generation;
      if (typeof generation !== "string" || !/^[1-9][0-9]*$/.test(generation)) return false;
      if (!(await matches(source, metadata))) return false;
      // Same-bucket copyTo is one operation. Keep the source generation as a
      // string and enforce creation at the provider, not with a prior exists check.
      await new Promise<void>((resolve, reject) => bucket.request({
        method: "POST",
        uri: `/o/${encodeURIComponent(staging)}/copyTo/b/${encodeURIComponent(bucketName)}/o/${encodeURIComponent(objectName)}`,
        qs: { sourceGeneration: generation, ifGenerationMatch: 0 },
        json: { contentType, cacheControl: "private, no-store", metadata: {} },
      }, (error) => error ? reject(error) : resolve()));
    } catch (error) {
      const code = (error as { code?: number }).code;
      if (code === 404) return false;
      if (code !== 412) throw error;
    }
    return (await savedMatches()) === true;
  }

  // Copy into a path that never has a client write grant. Verify the copy,
  // not the staging object, so replay of a still-valid PUT cannot change it.
  async finalizeYardMapImage(stagingPath: string, size: number, contentType: string): Promise<string | null> {
    let source: File;
    try {
      source = await this.getObjectEntityFile(stagingPath);
    } catch (error) {
      if (error instanceof ObjectNotFoundError) return null;
      throw error;
    }
    const [metadata] = await source.getMetadata();
    if (Number(metadata.size) !== size || metadata.contentType !== contentType || metadata.contentEncoding) return null;
    const pinned = source.bucket.file(source.name, { generation: metadata.generation });
    const objectPath = `/objects/yard-map-images/${randomUUID()}`;
    const { bucketName, objectName } = parseObjectPath(`${this.getPrivateObjectDir().replace(/\/$/, "")}${objectPath.slice("/objects".length)}`);
    const destination = objectStorageClient.bucket(bucketName).file(objectName);
    try {
      await pinned.copy(destination);
      if (await this.verifyUploadedImage(objectPath, size, contentType)) return objectPath;
      await destination.delete({ ignoreNotFound: true });
      return null;
    } catch (error) {
      await destination.delete({ ignoreNotFound: true }).catch(() => {});
      throw error;
    }
  }

  async copyObjectEntity(
    objectPath: string,
    countEntry?: { size: number; contentType: string },
  ): Promise<string> {
    const copiedPath = `/objects/uploads/${randomUUID()}`;
    if (countEntry) {
      // A logical count path points at client-writable staging. Resolve its
      // approved snapshot (or safely finalize a legacy attachment) before copy.
      if (!(await this.verifyAndSaveCountEntryImage(objectPath, countEntry.size, countEntry.contentType)) ||
          !(await this.verifyAndSaveImage(this.countEntryImagePath(objectPath), copiedPath,
            countEntry.size, countEntry.contentType))) throw new ObjectNotFoundError();
      // This new key is server-created and never receives a browser PUT grant.
      // Keep it as the logical upload so existing rollback deletion still works.
      return copiedPath;
    }
    const sourceFile = await this.getObjectEntityFile(objectPath);
    const privateObjectDir = this.getPrivateObjectDir();
    const fullPath = `${privateObjectDir}${copiedPath.slice("/objects".length)}`;
    const { bucketName, objectName } = parseObjectPath(fullPath);
    const destinationFile = objectStorageClient.bucket(bucketName).file(objectName);
    await sourceFile.copy(destinationFile);
    return copiedPath;
  }

  async deleteObjectEntity(objectPath: string): Promise<void> {
    const objectFile = await this.getObjectEntityFile(objectPath);
    await objectFile.delete({ ignoreNotFound: true });
  }

  normalizeObjectEntityPath(rawPath: string): string {
    if (!rawPath.startsWith('https://storage.googleapis.com/')) {
      return rawPath;
    }

    const url = new URL(rawPath);
    const rawObjectPath = url.pathname;

    let objectEntityDir = this.getPrivateObjectDir();
    if (!objectEntityDir.endsWith('/')) {
      objectEntityDir = `${objectEntityDir}/`;
    }

    if (!rawObjectPath.startsWith(objectEntityDir)) {
      return rawObjectPath;
    }

    const entityId = rawObjectPath.slice(objectEntityDir.length);
    return `/objects/${entityId}`;
  }

  async trySetObjectEntityAclPolicy(
    rawPath: string,
    aclPolicy: ObjectAclPolicy,
  ): Promise<string> {
    const normalizedPath = this.normalizeObjectEntityPath(rawPath);
    if (!normalizedPath.startsWith('/')) {
      return normalizedPath;
    }

    const objectFile = await this.getObjectEntityFile(normalizedPath);
    await setObjectAclPolicy(objectFile, aclPolicy);
    return normalizedPath;
  }

  async canAccessObjectEntity({
    userId,
    objectFile,
    requestedPermission,
  }: {
    userId?: string;
    objectFile: File;
    requestedPermission?: ObjectPermission;
  }): Promise<boolean> {
    return canAccessObject({
      userId,
      objectFile,
      requestedPermission: requestedPermission ?? ObjectPermission.READ,
    });
  }
}

function parseObjectPath(path: string): {
  bucketName: string;
  objectName: string;
} {
  if (!path.startsWith('/')) {
    path = `/${path}`;
  }
  const pathParts = path.split('/');
  if (pathParts.length < 3) {
    throw new Error('Invalid path: must contain at least a bucket name');
  }

  const bucketName = pathParts[1];
  const objectName = pathParts.slice(2).join('/');

  return {
    bucketName,
    objectName,
  };
}

async function signObjectURL({
  bucketName,
  objectName,
  method,
  ttlSec,
}: {
  bucketName: string;
  objectName: string;
  method: 'GET' | 'PUT' | 'DELETE' | 'HEAD';
  ttlSec: number;
}): Promise<string> {
  const request = {
    bucket_name: bucketName,
    object_name: objectName,
    method,
    expires_at: new Date(Date.now() + ttlSec * 1000).toISOString(),
  };
  const response = await fetch(
    `${REPLIT_SIDECAR_ENDPOINT}/object-storage/signed-object-url`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (!response.ok) {
    throw new Error(
      `Failed to sign object URL, errorcode: ${response.status}, ` +
        `make sure you're running on Replit`,
    );
  }

  const signedResponse = (await response.json()) as {
    signed_url?: unknown;
  };
  if (typeof signedResponse.signed_url !== "string") {
    throw new Error("Object storage returned an invalid signed URL response");
  }
  return signedResponse.signed_url;
}
