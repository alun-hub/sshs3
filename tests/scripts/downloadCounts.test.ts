import { describe, it, expect } from 'vitest';
import { badgeFiles, countByPlatform, parseBanked, platformOf } from '../../scripts/download-counts.mjs';

const asset = (name: string, download_count: number) => ({ name, download_count });

describe('download counts per platform', () => {
  it('sorts the release assets the build makes into platforms, and leaves the rest out', () => {
    expect(platformOf('sshs3-0.98.7-mac-arm64.zip')).toBe('macos');
    expect(platformOf('sshs3_0.98.7_amd64.deb')).toBe('linux');
    expect(platformOf('sshs3-0.98.7.x86_64.rpm')).toBe('linux');
    expect(platformOf('sshs3-0.98.7.AppImage')).toBe('linux');
    expect(platformOf('sshs3-Setup-0.98.7.exe')).toBe('windows');
    expect(platformOf('sshs3-0.98.7-portable.exe')).toBe('windows');
    expect(platformOf('sshs3-0.98.7.msi')).toBe('windows');
    expect(platformOf('sshs3-0.98.7.zip')).toBe('windows');
    for (const other of [
      'sshs3-policy-templates-0.98.7.zip',
      'sshs3-Setup-0.98.7.exe.blockmap',
      'latest.yml',
      'latest-linux.yml',
      'SHA256SUMS',
      'sbom.cdx.json',
    ]) {
      expect(platformOf(other), other).toBeNull();
    }
  });

  it('counts each platform and keeps the total as before, with what was banked from pruned releases', () => {
    const releases = [
      { assets: [asset('sshs3-1.0.0-mac-arm64.zip', 3), asset('sshs3-1.0.0.AppImage', 5), asset('latest-linux.yml', 40)] },
      { assets: [asset('sshs3-Setup-0.9.0.exe', 7), asset('SHA256SUMS', 2)] },
    ];
    expect(countByPlatform(releases.flatMap((r) => r.assets))).toEqual({ linux: 5, windows: 7, macos: 3 });

    const files = badgeFiles(releases, '100', '{"linux":10,"windows":20,"macos":1}');
    const message = (name: string) => JSON.parse(files[name]).message;
    expect(message('downloads.json')).toBe(String(3 + 5 + 40 + 7 + 2 + 100));
    expect(message('downloads-linux.json')).toBe('15');
    expect(message('downloads-windows.json')).toBe('27');
    expect(message('downloads-macos.json')).toBe('4');
    expect(JSON.parse(files['downloads-macos.json'])).toMatchObject({ schemaVersion: 1, label: 'macOS downloads' });
  });

  it('treats a missing or malformed banked value as zero', () => {
    expect(parseBanked(undefined)).toEqual({ linux: 0, windows: 0, macos: 0 });
    expect(parseBanked('not json')).toEqual({ linux: 0, windows: 0, macos: 0 });
    expect(parseBanked('{"macos":-3,"linux":"7","windows":2}')).toEqual({ linux: 0, windows: 2, macos: 0 });
    expect(JSON.parse(badgeFiles([], 'oops', '')['downloads.json']).message).toBe('0');
  });
});
