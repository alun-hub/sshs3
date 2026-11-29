// Types for scripts/download-counts.mjs, so the tests can import it.
export type Platform = 'linux' | 'windows' | 'macos';
export interface ReleaseAsset {
  name: string;
  download_count: number;
}
export declare const PLATFORMS: Platform[];
export declare function platformOf(name: string): Platform | null;
export declare function countByPlatform(assets: ReleaseAsset[]): Record<Platform, number>;
export declare function parseBanked(text: string | undefined): Record<Platform, number>;
export declare function badgeFiles(
  releases: { assets?: ReleaseAsset[] }[],
  prunedBase: string | undefined,
  prunedPlatforms: string | undefined
): Record<string, string>;
