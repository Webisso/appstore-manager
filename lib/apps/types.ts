export type AppPlatform = "ios" | "android";

export interface UnifiedAppPlatforms {
  ios?: {
    appId: string;
    gameCenterEnabled?: boolean;
  };
  android?: {
    packageName: string;
  };
}

export interface UnifiedAppSummary {
  /** URL-safe identifier — the bundle / package name. */
  bundleId: string;
  name: string;
  primaryLocale?: string;
  iconUrl?: string;
  platforms: UnifiedAppPlatforms;
}

export interface UnifiedAppLookup {
  bundleId: string;
  name: string;
  primaryLocale?: string;
  iconUrl?: string;
  platforms: UnifiedAppPlatforms;
}
