import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// The macOS version the published app really needs, read from sshs3-0.98.7-mac-arm64.zip:
// LSMinimumSystemVersion is 13.0 (set by Electron), and the bundled age-plugin-yubikey, which Team Vault runs, is
// built for 14.0. Homebrew and the user guide must not promise anything older.

const read = (file: string): string => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8');

describe('the minimum macOS version', () => {
  it('is Ventura (13) in the Homebrew cask', () => {
    const cask = read('packaging/homebrew/sshs3.rb');

    expect(cask.match(/^\s*depends_on macos: .*$/gm)?.map((line) => line.trim())).toEqual(['depends_on macos: :ventura']);
  });

  it('is 13 in the installation guide, and 14 for Team Vault', () => {
    expect(read('docs/user-guide/getting-started.md')).toContain('Apple silicon only, macOS 13 or later (Team Vault needs macOS 14 or later)');
    expect(read('docs/user-guide/team-vault.md')).toContain('macOS 14 or later');
  });

  // A tripwire: both numbers come from other projects' builds. When one of these versions changes, read the new
  // minimum from the built app (LSMinimumSystemVersion) and the plugin (LC_BUILD_VERSION) and update the above.
  it('was verified for the Electron and age-plugin-yubikey versions that are built', () => {
    expect(JSON.parse(read('package.json')).devDependencies.electron).toMatch(/^\^45\./);
    expect(read('.github/workflows/release.yml')).toContain('age-plugin-yubikey-v0.5.0-arm64-darwin.tar.gz');
  });
});
