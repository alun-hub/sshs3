import fsp from 'node:fs/promises';
import path from 'node:path';
import type { StorageType } from '../../shared/types/storage';

export const SAME_FILE_ERROR = 'Source and target are the same file';
export const SELF_COPY_DIR_ERROR = 'Cannot copy a folder into itself';

/**
 * Canonical form used only to compare two paths on one provider: native rules for local paths
 * (case-insensitive on Windows), posix rules with no trailing slash for SFTP, S3 and K8s
 * (and no leading slash for S3, where `/bucket/key` and `bucket/key` name the same object).
 */
export function comparablePath(providerType: StorageType, p: string): string {
  if (providerType === 'local') {
    const resolved = path.resolve(p);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  }
  const normalized = path.posix.normalize(p.replace(/\\/g, '/'));
  const withoutTrailing = normalized.length > 1 ? normalized.replace(/\/+$/, '') : normalized;
  if (providerType === 's3') {
    const stripped = withoutTrailing.replace(/^\/+/, '');
    return stripped === '.' ? '' : stripped;
  }
  return withoutTrailing;
}

/**
 * True when copying `sourcePath` to `targetPath` on the same provider would write a file onto itself
 * (the target is opened and truncated while the source is still being read). The caller must already
 * know both paths belong to one provider.
 */
export function isSamePathOnProvider(providerType: StorageType, sourcePath: string, targetPath: string): boolean {
  return comparablePath(providerType, sourcePath) === comparablePath(providerType, targetPath);
}

/**
 * True when `targetPath` lies strictly inside `sourcePath` on the same provider (e.g. `/dir` → `/dir/sub/dir`),
 * not when they are equal or merely share a name prefix (`/dir` → `/dir2`). The caller must already know both
 * paths belong to one provider.
 */
export function isSubPathOnProvider(providerType: StorageType, sourcePath: string, targetPath: string): boolean {
  const src = comparablePath(providerType, sourcePath);
  const dst = comparablePath(providerType, targetPath);
  if (src === dst) return false;

  if (providerType === 'local') {
    const rel = path.relative(src, dst);
    return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
  }

  if (providerType === 's3') {
    if (src === '') return dst !== '' && dst !== '..' && !dst.startsWith('../');
    return dst.startsWith(`${src}/`);
  }

  // POSIX providers (sftp, k8s): keep absolute and relative paths separate so '' (home dir)
  // is not compared blindly against '/...' (server root).
  const srcAbs = src.startsWith('/');
  const dstAbs = dst.startsWith('/');
  if (srcAbs !== dstAbs) return false;
  if (src === '/') return dst.length > 1;
  if (src === '.') return dst !== '..' && !dst.startsWith('../');
  return dst.startsWith(`${src}/`);
}

/** The resolver `isSameFileOnProvider` needs for a provider: its own `resolvePath` when it has one (a base-path sandbox), else identity. */
export function resolverFor(provider: unknown): (p: string) => string {
  const resolvePath = (provider as { resolvePath?: (p: string) => string } | null | undefined)?.resolvePath;
  return typeof resolvePath === 'function' ? (p) => resolvePath.call(provider, p) : (p) => p;
}

/**
 * Like `isSamePathOnProvider`, but for local files it also compares device and inode when the spelling differs. That
 * catches a differently-cased name on a case-insensitive filesystem (default on macOS), a symlink and a hard link to
 * the source, none of which a string comparison can see. A target that does not exist yet is never the same file.
 */
export async function isSameFileOnProvider(
  providerType: StorageType,
  sourcePath: string,
  targetPath: string,
  /** Maps a provider path to the real path (a `LocalStorageProvider` with a base path resolves relative paths against it). */
  resolve: (p: string) => string = (p) => p
): Promise<boolean> {
  const src = providerType === 'local' ? resolve(sourcePath) : sourcePath;
  const dst = providerType === 'local' ? resolve(targetPath) : targetPath;
  if (isSamePathOnProvider(providerType, src, dst)) return true;
  if (providerType !== 'local') return false;
  try {
    const [a, b] = await Promise.all([fsp.stat(src, { bigint: true }), fsp.stat(dst, { bigint: true })]);
    // Device and inode are authoritative: a hard link or symlink shares them whatever the file's size or mtime do meanwhile (a
    // growing log file would differ between the two stats). On a filesystem that reports no real inodes (0) the check stays off.
    return a.ino !== 0n && a.ino === b.ino && a.dev === b.dev;
  } catch {
    return false;
  }
}

/**
 * Like `isSubPathOnProvider`, but for local paths it also walks strict ancestors of `targetPath` and compares
 * device and inode against `sourcePath`. That catches a target reached through a symlink, bind mount or
 * differently-cased ancestor on macOS even when the target folder itself does not exist yet.
 */
export async function isTargetInsideSourceDirOnProvider(
  providerType: StorageType,
  sourcePath: string,
  targetPath: string,
  resolve: (p: string) => string = (p) => p
): Promise<boolean> {
  const src = providerType === 'local' ? resolve(sourcePath) : sourcePath;
  const dst = providerType === 'local' ? resolve(targetPath) : targetPath;
  if (isSubPathOnProvider(providerType, src, dst)) return true;
  if (providerType !== 'local') return false;

  let srcStat: { dev: bigint; ino: bigint };
  try {
    srcStat = await fsp.stat(src, { bigint: true });
  } catch {
    return false;
  }
  if (srcStat.ino === 0n) return false;

  const resolvedDst = path.resolve(dst);
  let current = path.dirname(resolvedDst);
  while (current !== resolvedDst) {
    try {
      const curStat = await fsp.stat(current, { bigint: true });
      if (curStat.ino !== 0n && curStat.ino === srcStat.ino && curStat.dev === srcStat.dev) {
        return true;
      }
    } catch {
      // Non-existent intermediate folder; keep walking up to the nearest existing ancestor.
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return false;
}
