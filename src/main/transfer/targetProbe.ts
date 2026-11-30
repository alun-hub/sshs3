import path from 'node:path';
import type { IStorageProvider } from '../../shared/types/storage';

/** What a transfer needs to know about a target name before it writes there. */

/**
 * Whether a name is taken on a storage provider. A symbolic link takes its name whatever it points to, also when it
 * leads nowhere, so it is asked about itself (`lstat`) where the provider can do that.
 */
export async function pathExists(
  provider: IStorageProvider,
  targetPath: string
): Promise<boolean> {
  try {
    await (provider.lstat ? provider.lstat(targetPath) : provider.stat(targetPath));
    return true;
  } catch {
    return false;
  }
}

/**
 * Throws when `targetPath` is a symbolic link that cannot be followed: it leads nowhere, loops, or points somewhere
 * closed to this user. Writing to such a name would create a file wherever the link points, outside the folder chosen
 * for the copy, so it is refused (as `cp` does). A link to something that exists is covered by the conflict question.
 */
export async function assertNotBrokenSymlink(provider: IStorageProvider, targetPath: string): Promise<void> {
  // No lstat (S3, pods), or nothing there that can be examined: the write itself then reports what is wrong.
  const entry = await provider.lstat?.(targetPath).catch(() => undefined);
  if (!entry?.isSymlink) return;
  try {
    await provider.stat(targetPath);
  } catch (err) {
    const name = path.posix.basename(targetPath.replace(/\\/g, '/'));
    throw new Error(`"${name}" is a symbolic link whose target cannot be reached. Rename or delete the link first.`, {
      cause: err,
    });
  }
}
