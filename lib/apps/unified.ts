import { fetchApps } from "@/lib/apple/apps";
import type { AppSummary } from "@/lib/apple/types";
import { fetchPlayApps } from "@/lib/google-play/apps";
import type { PlayAppSummary } from "@/lib/google-play/types";
import type { AppleCredentials } from "@/lib/apple/types";
import type { GooglePlayCredentials } from "@/lib/google-play/types";
import type { UnifiedAppLookup, UnifiedAppSummary } from "./types";

function normalizeBundleId(bundleId: string): string {
  return bundleId.trim().toLowerCase();
}

function mergePlatformApps(
  iosApps: AppSummary[],
  androidApps: PlayAppSummary[]
): UnifiedAppSummary[] {
  const byBundle = new Map<string, UnifiedAppSummary>();

  for (const app of iosApps) {
    const key = normalizeBundleId(app.bundleId);
    byBundle.set(key, {
      bundleId: app.bundleId,
      name: app.name,
      primaryLocale: app.primaryLocale,
      iconUrl: app.iconUrl,
      platforms: {
        ios: {
          appId: app.id,
          gameCenterEnabled: app.gameCenterEnabled,
        },
      },
    });
  }

  for (const app of androidApps) {
    const key = normalizeBundleId(app.packageName);
    const existing = byBundle.get(key);

    if (existing) {
      existing.platforms.android = { packageName: app.packageName };
      if (!existing.name || existing.name === "Untitled App") {
        existing.name = app.displayName;
      }
      continue;
    }

    byBundle.set(key, {
      bundleId: app.packageName,
      name: app.displayName,
      platforms: {
        android: { packageName: app.packageName },
      },
    });
  }

  return Array.from(byBundle.values()).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
}

export async function fetchUnifiedApps(options: {
  apple?: AppleCredentials;
  googlePlay?: GooglePlayCredentials;
}): Promise<UnifiedAppSummary[]> {
  const [iosApps, androidApps] = await Promise.all([
    options.apple ? fetchApps(options.apple).catch(() => [] as AppSummary[]) : [],
    options.googlePlay
      ? fetchPlayApps(options.googlePlay).catch(() => [] as PlayAppSummary[])
      : [],
  ]);

  if (iosApps.length === 0 && androidApps.length === 0) {
    if (!options.apple && !options.googlePlay) {
      throw new Error("At least one platform connection is required.");
    }
    throw new Error("No apps found for the connected platform(s).");
  }

  return mergePlatformApps(iosApps, androidApps);
}

export function findUnifiedApp(
  apps: UnifiedAppSummary[],
  bundleId: string
): UnifiedAppLookup | null {
  const normalized = normalizeBundleId(bundleId);
  const match = apps.find(
    (app) => normalizeBundleId(app.bundleId) === normalized
  );
  return match ?? null;
}

export async function lookupUnifiedApp(
  bundleId: string,
  options: {
    apple?: AppleCredentials;
    googlePlay?: GooglePlayCredentials;
  }
): Promise<UnifiedAppLookup | null> {
  const apps = await fetchUnifiedApps(options);
  return findUnifiedApp(apps, bundleId);
}

/** Backward compatibility: Apple numeric app IDs from older links. */
export function findUnifiedAppByIosId(
  apps: UnifiedAppSummary[],
  iosAppId: string
): UnifiedAppLookup | null {
  return (
    apps.find((app) => app.platforms.ios?.appId === iosAppId) ?? null
  );
}
