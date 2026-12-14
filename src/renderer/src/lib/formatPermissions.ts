import type { FilePermissionsFormat } from '@shared/types/settings';

export type PermissionsColumnMode = 'unix' | 'windowsLocal';

export interface PermissionsCellDisplay {
  text: string;
  title?: string;
}

const OCTAL_RE = /^[0-7]{3,4}$/;

export const WINDOWS_ATTRIBUTES_TOOLTIP =
  'Windows uses access control lists. Use Change Attributes, or Show in Explorer → Properties → Security.';

function triadToRwx(digit: number, specialBit: boolean, specialLower: string, specialUpper: string): string {
  const r = (digit & 4) !== 0 ? 'r' : '-';
  const w = (digit & 2) !== 0 ? 'w' : '-';
  const hasX = (digit & 1) !== 0;
  const x = specialBit ? (hasX ? specialLower : specialUpper) : hasX ? 'x' : '-';
  return `${r}${w}${x}`;
}

function triadToWords(digit: number): string {
  const parts: string[] = [];
  if ((digit & 4) !== 0) parts.push('read');
  if ((digit & 2) !== 0) parts.push('write');
  if ((digit & 1) !== 0) parts.push('execute');
  return parts.length > 0 ? parts.join(', ') : 'none';
}

/**
 * Converts a 3- or 4-digit octal permission string (e.g. "755" or "0644") into a 9-character symbolic
 * string (e.g. "rwxr-xr-x"), without a leading file-type character. Returns `null` for non-octal input.
 */
export function octalToSymbolic(octal: string): string | null {
  if (!OCTAL_RE.test(octal)) return null;
  const padded = octal.padStart(4, '0');
  const special = parseInt(padded[0], 8);
  const u = parseInt(padded[1], 8);
  const g = parseInt(padded[2], 8);
  const o = parseInt(padded[3], 8);
  return (
    triadToRwx(u, (special & 4) !== 0, 's', 'S') +
    triadToRwx(g, (special & 2) !== 0, 's', 'S') +
    triadToRwx(o, (special & 1) !== 0, 't', 'T')
  );
}

/** Formats a raw permission value for display in the Unix Perms column. */
export function formatPermissionsDisplay(
  raw: string | undefined,
  format: FilePermissionsFormat = 'symbolic'
): string {
  if (!raw) return '-';
  const symbolic = octalToSymbolic(raw);
  if (!symbolic) return raw;
  return format === 'octal' ? raw : symbolic;
}

/** Builds a human-readable tooltip showing both symbolic and octal forms plus owner/group/others breakdown. */
export function formatPermissionsTooltip(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const symbolic = octalToSymbolic(raw);
  if (!symbolic) return raw;
  const padded = raw.padStart(4, '0');
  const u = parseInt(padded[1], 8);
  const g = parseInt(padded[2], 8);
  const o = parseInt(padded[3], 8);
  return `${symbolic} (${padded}) — Owner: ${triadToWords(u)} · Group: ${triadToWords(g)} · Others: ${triadToWords(o)}`;
}

/** Formats both text and tooltip for the FileList permissions/attributes cell across Unix and local Windows panes. */
export function formatPermissionsCell(
  raw: string | undefined,
  format: FilePermissionsFormat = 'symbolic',
  mode: PermissionsColumnMode = 'unix'
): PermissionsCellDisplay {
  if (mode === 'windowsLocal') {
    return {
      text: raw || '',
      title: WINDOWS_ATTRIBUTES_TOOLTIP,
    };
  }
  return {
    text: formatPermissionsDisplay(raw, format),
    title: formatPermissionsTooltip(raw),
  };
}

/** Formats the detailed permissions/attributes line for PropertiesModal. */
export function formatPermissionsDetailed(
  raw: string | undefined,
  mode: PermissionsColumnMode = 'unix'
): string {
  if (mode === 'windowsLocal') {
    return raw || 'Normal';
  }
  if (!raw) return '-';
  const symbolic = octalToSymbolic(raw);
  if (!symbolic) return raw;
  return `${symbolic} (${raw.padStart(4, '0')})`;
}
