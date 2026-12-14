import { describe, expect, it } from 'vitest';
import {
  WINDOWS_ATTRIBUTES_TOOLTIP,
  formatPermissionsCell,
  formatPermissionsDetailed,
  formatPermissionsDisplay,
  formatPermissionsTooltip,
  octalToSymbolic,
} from './formatPermissions';

describe('octalToSymbolic', () => {
  it('converts standard 3- and 4-digit octal modes to 9-character symbolic notation', () => {
    expect(octalToSymbolic('755')).toBe('rwxr-xr-x');
    expect(octalToSymbolic('0644')).toBe('rw-r--r--');
    expect(octalToSymbolic('600')).toBe('rw-------');
    expect(octalToSymbolic('000')).toBe('---------');
    expect(octalToSymbolic('777')).toBe('rwxrwxrwx');
  });

  it('handles 4-digit special bits (setuid, setgid, sticky)', () => {
    expect(octalToSymbolic('4755')).toBe('rwsr-xr-x');
    expect(octalToSymbolic('4644')).toBe('rwSr--r--');
    expect(octalToSymbolic('2755')).toBe('rwxr-sr-x');
    expect(octalToSymbolic('2644')).toBe('rw-r-Sr--');
    expect(octalToSymbolic('1777')).toBe('rwxrwxrwt');
    expect(octalToSymbolic('1666')).toBe('rw-rw-rwT');
  });

  it('returns null for non-octal values', () => {
    expect(octalToSymbolic('')).toBeNull();
    expect(octalToSymbolic('Read-only')).toBeNull();
    expect(octalToSymbolic('888')).toBeNull();
    expect(octalToSymbolic('75')).toBeNull();
  });
});

describe('formatPermissionsDisplay', () => {
  it('formats octal according to chosen format and passes non-octal values through', () => {
    expect(formatPermissionsDisplay('755', 'symbolic')).toBe('rwxr-xr-x');
    expect(formatPermissionsDisplay('755', 'octal')).toBe('755');
    expect(formatPermissionsDisplay('Read-only', 'symbolic')).toBe('Read-only');
    expect(formatPermissionsDisplay('Read-only', 'octal')).toBe('Read-only');
    expect(formatPermissionsDisplay(undefined, 'symbolic')).toBe('-');
    expect(formatPermissionsDisplay('', 'symbolic')).toBe('-');
  });
});

describe('formatPermissionsTooltip', () => {
  it('explains octal modes with both notations and owner/group/others breakdown', () => {
    expect(formatPermissionsTooltip('755')).toBe(
      'rwxr-xr-x (0755) — Owner: read, write, execute · Group: read, execute · Others: read, execute'
    );
    expect(formatPermissionsTooltip('600')).toBe(
      'rw------- (0600) — Owner: read, write · Group: none · Others: none'
    );
  });

  it('returns raw text for non-octal non-empty values and undefined for missing/empty values', () => {
    expect(formatPermissionsTooltip('Read-only')).toBe('Read-only');
    expect(formatPermissionsTooltip('')).toBeUndefined();
    expect(formatPermissionsTooltip(undefined)).toBeUndefined();
  });
});

describe('formatPermissionsCell', () => {
  it('formats unix mode according to symbolic/octal preference', () => {
    expect(formatPermissionsCell('644', 'symbolic', 'unix')).toEqual({
      text: 'rw-r--r--',
      title: 'rw-r--r-- (0644) — Owner: read, write · Group: read · Others: read',
    });
    expect(formatPermissionsCell('644', 'octal', 'unix')).toEqual({
      text: '644',
      title: 'rw-r--r-- (0644) — Owner: read, write · Group: read · Others: read',
    });
    expect(formatPermissionsCell(undefined, 'symbolic', 'unix')).toEqual({
      text: '-',
      title: undefined,
    });
  });

  it('formats windowsLocal mode with empty cell for normal files, Read-only passthrough, and ACL tooltip', () => {
    expect(formatPermissionsCell('', 'symbolic', 'windowsLocal')).toEqual({
      text: '',
      title: WINDOWS_ATTRIBUTES_TOOLTIP,
    });
    expect(formatPermissionsCell(undefined, 'octal', 'windowsLocal')).toEqual({
      text: '',
      title: WINDOWS_ATTRIBUTES_TOOLTIP,
    });
    expect(formatPermissionsCell('Read-only', 'octal', 'windowsLocal')).toEqual({
      text: 'Read-only',
      title: WINDOWS_ATTRIBUTES_TOOLTIP,
    });
  });
});

describe('formatPermissionsDetailed', () => {
  it('shows both symbolic and octal in unix mode, and Read-only/Normal in windowsLocal mode', () => {
    expect(formatPermissionsDetailed('644', 'unix')).toBe('rw-r--r-- (0644)');
    expect(formatPermissionsDetailed(undefined, 'unix')).toBe('-');
    expect(formatPermissionsDetailed('Read-only', 'windowsLocal')).toBe('Read-only');
    expect(formatPermissionsDetailed('', 'windowsLocal')).toBe('Normal');
    expect(formatPermissionsDetailed(undefined, 'windowsLocal')).toBe('Normal');
  });
});
