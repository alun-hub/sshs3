import type { TeamVaultCardIdentity } from '@shared/types/teamVault';

/**
 * The identity to preselect: with one YubiKey connected, its newest by creation date, the likeliest to be the one in
 * use. With several cards there is no safe guess, so nothing is preselected.
 */
export function defaultCardIdentity(list: TeamVaultCardIdentity[]): string {
  if (list.length === 0 || new Set(list.map((i) => i.serial)).size > 1) return '';
  const time = (i: TeamVaultCardIdentity) => Date.parse(i.created) || 0;
  return list.reduce((newest, i) => (time(i) >= time(newest) ? i : newest)).recipient;
}
