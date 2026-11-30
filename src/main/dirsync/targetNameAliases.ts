/**
 * A case-insensitive file system (APFS as macOS formats it, NTFS) also finds "Readme.md" as "README.md", and APFS
 * under either Unicode normalization form as well. A directory sync that matched names only exactly would copy
 * "README.md" over such a file and then delete "Readme.md", the very same file, as extraneous. So a target entry the
 * target reaches under the source's spelling too is compared under that spelling.
 */

/** Ways two names can be one on disk, closest first, so that a twin differing only in case wins over a looser one. */
const NAME_FOLDS: Array<(name: string) => string> = [
  (name) => name.toLowerCase(),
  (name) => name.normalize('NFC').toLowerCase(),
];

function splitPath(relativePath: string): { parent: string; name: string } {
  const slash = relativePath.lastIndexOf('/');
  return { parent: relativePath.slice(0, Math.max(slash, 0)), name: relativePath.slice(slash + 1) };
}

const joinRelative = (parent: string, name: string): string => (parent ? `${parent}/${name}` : name);

/**
 * Returns, for every target path, the path to compare it under: the source's spelling where `targetFinds` confirms
 * that the target reaches an entry by it, else its own name. An aliased folder takes what lies below it along.
 * Paths are relative and '/'-separated. `targetFinds` is only asked about source names that the target does not list
 * but that resemble one it does.
 */
export async function alignTargetPaths(
  sourcePaths: Iterable<string>,
  targetPaths: Iterable<string>,
  targetFinds: (relativePath: string) => Promise<boolean>
): Promise<Map<string, string>> {
  const source = new Set(sourcePaths);
  const targets = [...new Set(targetPaths)];
  const listed = new Set(targets);

  // The source names that are free to be an alias, per fold, keyed by parent folder and folded name.
  const candidates = NAME_FOLDS.map((fold) => {
    const index = new Map<string, string[]>();
    for (const sourcePath of source) {
      if (listed.has(sourcePath)) continue;
      const { parent, name } = splitPath(sourcePath);
      const key = joinRelative(parent, fold(name));
      index.set(key, [...(index.get(key) ?? []), sourcePath]);
    }
    return index;
  });

  const aligned = new Map<string, string>();
  const claimed = new Set<string>();
  const depth = (relativePath: string): number => relativePath.split('/').length;
  const depths = [...new Set(targets.map(depth))].sort((a, b) => a - b);

  // Parents first: a child is looked up under its folder's aligned name.
  for (const level of depths) {
    let open: Array<{ target: string; parent: string; name: string }> = [];
    for (const target of targets.filter((t) => depth(t) === level)) {
      const { parent, name } = splitPath(target);
      const alignedParent = aligned.get(parent) ?? parent;
      const own = joinRelative(alignedParent, name);
      if (source.has(own)) {
        aligned.set(target, own);
        claimed.add(own);
      } else {
        open.push({ target, parent: alignedParent, name });
      }
    }

    for (const [i, fold] of NAME_FOLDS.entries()) {
      const unmatched: typeof open = [];
      for (const entry of open) {
        let match: string | undefined;
        for (const candidate of candidates[i].get(joinRelative(entry.parent, fold(entry.name))) ?? []) {
          if (!claimed.has(candidate) && (await targetFinds(candidate))) {
            match = candidate;
            break;
          }
        }
        if (match === undefined) {
          unmatched.push(entry);
        } else {
          aligned.set(entry.target, match);
          claimed.add(match);
        }
      }
      open = unmatched;
    }

    for (const entry of open) aligned.set(entry.target, joinRelative(entry.parent, entry.name));
  }

  return aligned;
}
