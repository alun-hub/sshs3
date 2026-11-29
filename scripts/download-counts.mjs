#!/usr/bin/env node
// Download counts of the GitHub releases, in total and per platform, for the README badges
// (.github/workflows/downloads-badge.yml) and for banking the counts of releases deploy.sh prunes.
//
//   node scripts/download-counts.mjs badges <releases.json> <out-dir>
//       releases.json: the GitHub API's release list. Writes downloads.json (every asset, as before)
//       and downloads-<platform>.json (installable packages only) as shields.io endpoint JSON, adding
//       the banked counts from DOWNLOADS_PRUNED_BASE and DOWNLOADS_PRUNED_PLATFORMS.
//   node scripts/download-counts.mjs bank <assets.jsonl> [current-platforms-json]
//       assets.jsonl: one JSON array of {name, download_count} per pruned release. Prints the new
//       DOWNLOADS_PRUNED_PLATFORMS value: the current one plus those releases' packages per platform.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const PLATFORMS = ['linux', 'windows', 'macos'];

/**
 * The platform an installable release asset is for, or null for everything else: checksums, the SBOM, policy
 * templates, blockmaps, and the latest*.yml files the app's update check fetches (which are not downloads).
 */
export function platformOf(name) {
  if (/-mac-[a-z0-9_]+\.zip$/i.test(name)) return 'macos';
  if (/\.(deb|rpm|AppImage)$/.test(name)) return 'linux';
  if (/\.(exe|msi)$/i.test(name) || /^sshs3-\d+\.\d+\.\d+\.zip$/.test(name)) return 'windows';
  return null;
}

/** Downloads per platform of a list of assets ({name, download_count}). */
export function countByPlatform(assets) {
  const counts = Object.fromEntries(PLATFORMS.map((p) => [p, 0]));
  for (const asset of assets) {
    const platform = platformOf(asset.name);
    if (platform) counts[platform] += Number(asset.download_count) || 0;
  }
  return counts;
}

/** A banked per-platform JSON value, read leniently: anything malformed counts as zero. */
export function parseBanked(text) {
  let parsed = {};
  try {
    parsed = JSON.parse(text || '{}');
  } catch {
    parsed = {};
  }
  return Object.fromEntries(
    PLATFORMS.map((p) => [p, Number.isSafeInteger(parsed?.[p]) && parsed[p] >= 0 ? parsed[p] : 0])
  );
}

function addCounts(a, b) {
  return Object.fromEntries(PLATFORMS.map((p) => [p, a[p] + b[p]]));
}

const LABELS = { linux: 'Linux downloads', windows: 'Windows downloads', macos: 'macOS downloads' };

/** The badge files: name → shields.io endpoint JSON. */
export function badgeFiles(releases, prunedBase, prunedPlatforms) {
  const assets = releases.flatMap((r) => r.assets ?? []);
  const base = /^\d+$/.test(String(prunedBase ?? '')) ? Number(prunedBase) : 0;
  const total = assets.reduce((sum, a) => sum + (Number(a.download_count) || 0), 0) + base;
  const perPlatform = addCounts(countByPlatform(assets), parseBanked(prunedPlatforms));
  const badge = (label, message) => `${JSON.stringify({ schemaVersion: 1, label, message: String(message), color: 'success' })}\n`;
  return {
    'downloads.json': badge('downloads', total),
    ...Object.fromEntries(PLATFORMS.map((p) => [`downloads-${p}.json`, badge(LABELS[p], perPlatform[p])])),
  };
}

function main([command, ...args]) {
  if (command === 'badges') {
    const [releasesFile, outDir] = args;
    const releases = JSON.parse(fs.readFileSync(releasesFile, 'utf8')).flat();
    const files = badgeFiles(releases, process.env.DOWNLOADS_PRUNED_BASE, process.env.DOWNLOADS_PRUNED_PLATFORMS);
    for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(outDir, name), content);
    process.stdout.write(Object.entries(files).map(([n, c]) => `${n}: ${JSON.parse(c).message}`).join('\n') + '\n');
    return;
  }
  if (command === 'bank') {
    const [assetsFile, current] = args;
    const lines = fs.readFileSync(assetsFile, 'utf8').split('\n').filter((l) => l.trim());
    const pruned = countByPlatform(lines.flatMap((l) => JSON.parse(l)));
    process.stdout.write(`${JSON.stringify(addCounts(parseBanked(current), pruned))}\n`);
    return;
  }
  process.stderr.write('Usage: download-counts.mjs badges <releases.json> <out-dir> | bank <assets.jsonl> [current-json]\n');
  process.exit(2);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2));
