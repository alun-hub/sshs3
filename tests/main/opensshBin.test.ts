import { describe, it, expect } from 'vitest';
import { opensshBin } from '../../src/main/ssh/opensshBin';

describe('opensshBin', () => {
  it("runs Apple's own agent tools on macOS, whatever PATH holds", () => {
    expect(opensshBin('ssh-agent', 'darwin')).toBe('/usr/bin/ssh-agent');
    expect(opensshBin('ssh-add', 'darwin')).toBe('/usr/bin/ssh-add');
  });

  it('leaves Windows and Linux on PATH', () => {
    expect(opensshBin('ssh-add', 'win32')).toBe('ssh-add.exe');
    expect(opensshBin('ssh-agent', 'linux')).toBe('ssh-agent');
  });
});
