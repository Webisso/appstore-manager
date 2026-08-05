import { describe, expect, it } from "vitest";
import type { AppSummary } from "@/lib/apple/types";
import type { PlayAppSummary } from "@/lib/google-play/types";

// Test merge logic inline (same rules as fetchUnifiedApps merge)
function mergePlatformApps(
  iosApps: AppSummary[],
  androidApps: PlayAppSummary[]
) {
  const byBundle = new Map<
    string,
    {
      bundleId: string;
      name: string;
      platforms: {
        ios?: { appId: string };
        android?: { packageName: string };
      };
    }
  >();

  for (const app of iosApps) {
    const key = app.bundleId.trim().toLowerCase();
    byBundle.set(key, {
      bundleId: app.bundleId,
      name: app.name,
      platforms: { ios: { appId: app.id } },
    });
  }

  for (const app of androidApps) {
    const key = app.packageName.trim().toLowerCase();
    const existing = byBundle.get(key);
    if (existing) {
      existing.platforms.android = { packageName: app.packageName };
      continue;
    }
    byBundle.set(key, {
      bundleId: app.packageName,
      name: app.displayName,
      platforms: { android: { packageName: app.packageName } },
    });
  }

  return Array.from(byBundle.values());
}

describe("mergePlatformApps", () => {
  it("merges iOS and Android apps with the same bundle id", () => {
    const merged = mergePlatformApps(
      [
        {
          id: "123",
          name: "My Game",
          bundleId: "com.example.game",
        },
      ],
      [{ packageName: "com.example.game", displayName: "My Game Android" }]
    );

    expect(merged).toHaveLength(1);
    expect(merged[0].platforms.ios?.appId).toBe("123");
    expect(merged[0].platforms.android?.packageName).toBe("com.example.game");
  });

  it("keeps separate entries when bundle ids differ", () => {
    const merged = mergePlatformApps(
      [{ id: "1", name: "iOS Only", bundleId: "com.example.ios" }],
      [{ packageName: "com.example.android", displayName: "Android Only" }]
    );

    expect(merged).toHaveLength(2);
  });
});
