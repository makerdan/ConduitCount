// Disposable CLI fixture preload only; never imported by production gate code.
// Unlike Node permission mode, this preserves real fsync semantics.
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { syncBuiltinESMExports } from "node:module";

const local = path.resolve(".local");
function check(file) {
  if (file instanceof URL) file = fileURLToPath(file);
  if (Buffer.isBuffer(file)) file = file.toString();
  // Raw descriptors are not path-addressable; gate handle writes are covered
  // by checked writable open calls. Unknown descriptor mutation fails closed.
  if (typeof file !== "string") throw new Error("WRITE_BOUNDARY: unknown write target");
  const resolved = path.resolve(file);
  if (
    process.env.FG_TEST_DENY_LOCAL_WRITES === "1" &&
    (resolved === local || resolved.startsWith(`${local}${path.sep}`))
  ) {
    const error = new Error(`EROFS: read-only file system: ${resolved}`);
    error.code = "EROFS";
    throw error;
  }
  if (resolved !== local && !resolved.startsWith(`${local}${path.sep}`)) {
    throw new Error(`WRITE_BOUNDARY: nonlocal write rejected: ${resolved}`);
  }
  // Do not permit symlink parents to turn a lexical local path into an escape.
  let parent = resolved;
  while (parent !== path.dirname(local)) {
    try {
      if (fs.lstatSync(parent).isSymbolicLink()) {
        throw new Error(`WRITE_BOUNDARY: symlink write target rejected: ${parent}`);
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    parent = path.dirname(parent);
  }
}

const mutations = {
  writeFile: [0], appendFile: [0], truncate: [0],
  mkdir: [0], mkdtemp: [0], rm: [0], rmdir: [0], unlink: [0],
  rename: [0, 1], link: [0, 1], symlink: [1],
  copyFile: [1], cp: [1],
  chmod: [0], chown: [0], lchmod: [0], lchown: [0],
  utimes: [0], lutimes: [0],
};
function wrap(object, name, inspect) {
  const original = object[name];
  if (typeof original !== "function") return;
  object[name] = function (...args) {
    inspect(args);
    return Reflect.apply(original, this, args);
  };
}
for (const [name, indices] of Object.entries(mutations)) {
  const inspect = (args) => indices.forEach((i) => check(args[i]));
  wrap(fs, name, inspect);
  wrap(fs, `${name}Sync`, inspect);
  wrap(fsp, name, inspect);
}
function inspectOpen([file, flags = "r"]) {
  const writing = typeof flags === "number"
    ? (flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_TRUNC | fs.constants.O_APPEND)) !== 0
    : /[wa+]/.test(flags);
  if (writing) check(file);
}
wrap(fs, "open", inspectOpen);
wrap(fs, "openSync", inspectOpen);
const originalOpen = fsp.open;
fsp.open = async function (...args) {
  inspectOpen(args);
  const handle = await Reflect.apply(originalOpen, this, args);
  // Read-only opens can still expose metadata-mutating handle methods.
  for (const name of [
    "write", "writev", "writeFile", "appendFile", "truncate",
    "chmod", "chown", "utimes", "sync", "datasync", "createWriteStream",
  ]) {
    wrap(handle, name, () => check(args[0]));
  }
  return handle;
};
wrap(fs, "createWriteStream", ([file]) => check(file));
// Block direct descriptor APIs: production uses checked FileHandles instead.
for (const name of ["write", "writev", "ftruncate", "fchmod", "fchown", "futimes"]) {
  wrap(fs, name, () => { throw new Error("WRITE_BOUNDARY: raw descriptor mutation rejected"); });
  wrap(fs, `${name}Sync`, () => { throw new Error("WRITE_BOUNDARY: raw descriptor mutation rejected"); });
}
syncBuiltinESMExports();
