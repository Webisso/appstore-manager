import { appleFetch, AppleApiClientError } from "./client";
import { getResourceAttributes } from "./apps";
import type {
  AppleCredentials,
  GameCenterAchievementImportItem,
  GameCenterAchievementLocalization,
  GameCenterAchievementSummary,
  GameCenterAchievementsPayload,
  GameCenterDetailSummary,
  JsonApiResource,
  JsonApiResponse,
} from "./types";

interface GameCenterDetailAttributes {
  achievementEnabled?: boolean;
  challengeEnabled?: boolean;
  arcadeEnabled?: boolean;
}

interface GameCenterAchievementAttributes {
  referenceName?: string;
  vendorIdentifier?: string;
  points?: number;
  showBeforeEarned?: boolean;
  repeatable?: boolean;
  archived?: boolean;
}

interface GameCenterAchievementLocalizationAttributes {
  locale?: string;
  name?: string;
  beforeEarnedDescription?: string;
  afterEarnedDescription?: string;
}

function mapAchievementLocalization(
  resource: JsonApiResource<GameCenterAchievementLocalizationAttributes>
): GameCenterAchievementLocalization {
  const attrs = getResourceAttributes(resource) ?? {};
  return {
    id: resource.id,
    locale: attrs.locale ?? "unknown",
    name: attrs.name ?? "",
    beforeEarnedDescription: attrs.beforeEarnedDescription ?? "",
    afterEarnedDescription: attrs.afterEarnedDescription ?? "",
  };
}

async function fetchAchievementLocalizations(
  credentials: AppleCredentials,
  achievementId: string
): Promise<GameCenterAchievementLocalization[]> {
  try {
    const response = await appleFetch<
      JsonApiResponse<GameCenterAchievementLocalizationAttributes>
    >(credentials, `/gameCenterAchievements/${achievementId}/localizations`, {
      searchParams: { limit: 50 },
    });

    const items = Array.isArray(response.data)
      ? response.data
      : response.data
        ? [response.data]
        : [];

    return items.map(mapAchievementLocalization);
  } catch {
    return [];
  }
}

async function fetchAllAchievements(
  credentials: AppleCredentials,
  gameCenterDetailId: string
): Promise<JsonApiResource<GameCenterAchievementAttributes>[]> {
  const all: JsonApiResource<GameCenterAchievementAttributes>[] = [];
  let nextUrl: string | undefined;

  do {
    const response: JsonApiResponse<GameCenterAchievementAttributes> = nextUrl
      ? await appleFetch<JsonApiResponse<GameCenterAchievementAttributes>>(
          credentials,
          nextUrl
        )
      : await appleFetch<JsonApiResponse<GameCenterAchievementAttributes>>(
          credentials,
          `/gameCenterDetails/${gameCenterDetailId}/gameCenterAchievements`,
          {
            searchParams: {
              limit: 200,
              "fields[gameCenterAchievements]":
                "referenceName,vendorIdentifier,points,showBeforeEarned,repeatable,archived",
            },
          }
        );

    const page = Array.isArray(response.data)
      ? response.data
      : response.data
        ? [response.data]
        : [];

    all.push(...page);
    nextUrl = response.links?.next;
  } while (nextUrl);

  return all;
}

export async function fetchGameCenterDetailForApp(
  credentials: AppleCredentials,
  appId: string
): Promise<GameCenterDetailSummary | null> {
  try {
    const response = await appleFetch<
      JsonApiResponse<GameCenterDetailAttributes>
    >(credentials, `/apps/${appId}/gameCenterDetail`);

    const detail = Array.isArray(response.data)
      ? response.data[0]
      : response.data;

    if (!detail?.id) return null;

    const attrs = getResourceAttributes(detail) ?? {};
    return {
      id: detail.id,
      achievementEnabled: attrs.achievementEnabled,
      challengeEnabled: attrs.challengeEnabled,
      arcadeEnabled: attrs.arcadeEnabled,
    };
  } catch (error) {
    if (error instanceof AppleApiClientError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

export async function isGameCenterEnabledForApp(
  credentials: AppleCredentials,
  appId: string
): Promise<boolean> {
  const detail = await fetchGameCenterDetailForApp(credentials, appId);
  return detail !== null;
}

export async function fetchGameCenterAchievements(
  credentials: AppleCredentials,
  appId: string
): Promise<GameCenterAchievementsPayload> {
  const gameCenterDetail = await fetchGameCenterDetailForApp(credentials, appId);

  if (!gameCenterDetail) {
    return { gameCenterDetail: null, achievements: [] };
  }

  const achievementResources = await fetchAllAchievements(
    credentials,
    gameCenterDetail.id
  );

  const achievements = await Promise.all(
    achievementResources.map(async (resource) => {
      const attrs = getResourceAttributes(resource) ?? {};
      const localizations = await fetchAchievementLocalizations(
        credentials,
        resource.id
      );

      return {
        id: resource.id,
        referenceName: attrs.referenceName ?? "Untitled",
        vendorIdentifier: attrs.vendorIdentifier ?? "",
        points: attrs.points ?? 0,
        showBeforeEarned: attrs.showBeforeEarned ?? false,
        repeatable: attrs.repeatable ?? false,
        archived: attrs.archived,
        localizations,
      } satisfies GameCenterAchievementSummary;
    })
  );

  return {
    gameCenterDetail,
    achievements: achievements.sort((a, b) =>
      a.referenceName.localeCompare(b.referenceName)
    ),
  };
}

async function createAchievement(
  credentials: AppleCredentials,
  gameCenterDetailId: string,
  item: GameCenterAchievementImportItem
): Promise<string> {
  const response = await appleFetch<
    JsonApiResponse<GameCenterAchievementAttributes>
  >(credentials, "/gameCenterAchievements", {
    method: "POST",
    body: {
      data: {
        type: "gameCenterAchievements",
        attributes: {
          referenceName: item.referenceName,
          vendorIdentifier: item.vendorIdentifier,
          points: item.points,
          showBeforeEarned: item.showBeforeEarned ?? true,
          repeatable: item.repeatable ?? false,
        },
        relationships: {
          gameCenterDetail: {
            data: {
              type: "gameCenterDetails",
              id: gameCenterDetailId,
            },
          },
        },
      },
    },
  });

  const created = Array.isArray(response.data)
    ? response.data[0]
    : response.data;

  if (!created?.id) {
    throw new Error("Achievement was created but no ID was returned.");
  }

  return created.id;
}

async function createAchievementLocalization(
  credentials: AppleCredentials,
  achievementId: string,
  localization: GameCenterAchievementImportItem["localizations"][number]
): Promise<void> {
  await appleFetch(credentials, "/gameCenterAchievementLocalizations", {
    method: "POST",
    body: {
      data: {
        type: "gameCenterAchievementLocalizations",
        attributes: {
          locale: localization.locale,
          name: localization.name,
          beforeEarnedDescription: localization.beforeEarnedDescription,
          afterEarnedDescription: localization.afterEarnedDescription,
        },
        relationships: {
          gameCenterAchievement: {
            data: {
              type: "gameCenterAchievements",
              id: achievementId,
            },
          },
        },
      },
    },
  });
}

export interface ImportAchievementResult {
  vendorIdentifier: string;
  referenceName: string;
  achievementId?: string;
  status: "created" | "skipped";
  error?: string;
}

export async function importGameCenterAchievements(
  credentials: AppleCredentials,
  appId: string,
  items: GameCenterAchievementImportItem[],
  existingVendorIds: Set<string>
): Promise<ImportAchievementResult[]> {
  const gameCenterDetail = await fetchGameCenterDetailForApp(credentials, appId);

  if (!gameCenterDetail) {
    throw new Error(
      "Game Center is not configured for this app. Enable it in App Store Connect first."
    );
  }

  const results: ImportAchievementResult[] = [];

  for (const item of items) {
    if (existingVendorIds.has(item.vendorIdentifier)) {
      results.push({
        vendorIdentifier: item.vendorIdentifier,
        referenceName: item.referenceName,
        status: "skipped",
        error: "Already exists (same vendorIdentifier).",
      });
      continue;
    }

    try {
      const achievementId = await createAchievement(
        credentials,
        gameCenterDetail.id,
        item
      );

      for (const localization of item.localizations) {
        await createAchievementLocalization(
          credentials,
          achievementId,
          localization
        );
      }

      existingVendorIds.add(item.vendorIdentifier);
      results.push({
        vendorIdentifier: item.vendorIdentifier,
        referenceName: item.referenceName,
        achievementId,
        status: "created",
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to create achievement.";
      results.push({
        vendorIdentifier: item.vendorIdentifier,
        referenceName: item.referenceName,
        status: "skipped",
        error: message,
      });
    }
  }

  return results;
}

export function achievementsToImportFile(
  achievements: GameCenterAchievementSummary[]
): { version: 1; achievements: GameCenterAchievementImportItem[] } {
  return {
    version: 1,
    achievements: achievements.map((achievement) => ({
      referenceName: achievement.referenceName,
      vendorIdentifier: achievement.vendorIdentifier,
      points: achievement.points,
      showBeforeEarned: achievement.showBeforeEarned,
      repeatable: achievement.repeatable,
      localizations: achievement.localizations.map((loc) => ({
        locale: loc.locale,
        name: loc.name,
        beforeEarnedDescription: loc.beforeEarnedDescription,
        afterEarnedDescription: loc.afterEarnedDescription,
      })),
    })),
  };
}
