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

const BROKEN_IMAGE_STATES = new Set(["AWAITING_UPLOAD", "FAILED"]);

function mapAchievementLocalization(
  resource: JsonApiResource<GameCenterAchievementLocalizationAttributes>,
  included: JsonApiResource[]
): GameCenterAchievementLocalization {
  const attrs = getResourceAttributes(resource) ?? {};
  const imageRef = resource.relationships?.gameCenterAchievementImage?.data;
  const imageId = Array.isArray(imageRef) ? imageRef[0]?.id : imageRef?.id;
  const image = included.find(
    (entry) =>
      entry.type === "gameCenterAchievementImages" && entry.id === imageId
  );
  const delivery = image?.attributes?.assetDeliveryState as
    | { state?: string }
    | null
    | undefined;
  return {
    id: resource.id,
    locale: attrs.locale ?? "unknown",
    name: attrs.name ?? "",
    beforeEarnedDescription: attrs.beforeEarnedDescription ?? "",
    afterEarnedDescription: attrs.afterEarnedDescription ?? "",
    imageId,
    hasImage:
      Boolean(imageId) && !BROKEN_IMAGE_STATES.has(delivery?.state ?? ""),
  };
}

export async function fetchAchievementLocalizations(
  credentials: AppleCredentials,
  achievementId: string
): Promise<GameCenterAchievementLocalization[]> {
  const response = await appleFetch<
    JsonApiResponse<GameCenterAchievementLocalizationAttributes>
  >(credentials, `/gameCenterAchievements/${achievementId}/localizations`, {
    searchParams: { limit: 50, include: "gameCenterAchievementImage" },
  });

  const items = Array.isArray(response.data)
    ? response.data
    : response.data
      ? [response.data]
      : [];

  return items.map((item) =>
    mapAchievementLocalization(item, response.included ?? [])
  );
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
      ).catch(() => []);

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

/** Localizations sent to Apple at the same time for one achievement. */
const LOCALIZATION_CONCURRENCY = 4;
const RATE_LIMIT_RETRY_DELAYS_MS = [2_000, 5_000];

export async function retryWhenRateLimited<T>(run: () => Promise<T>): Promise<T> {
  for (const delayMs of RATE_LIMIT_RETRY_DELAYS_MS) {
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof AppleApiClientError) || error.status !== 429) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  return run();
}

export interface ImportAchievementResult {
  vendorIdentifier: string;
  referenceName: string;
  achievementId?: string;
  /** "completed": it existed already and its missing localizations were added. */
  status: "created" | "completed" | "skipped" | "failed";
  addedLocales: string[];
  error?: string;
}

async function importAchievement(
  credentials: AppleCredentials,
  gameCenterDetailId: string,
  item: GameCenterAchievementImportItem,
  existingId: string | undefined
): Promise<ImportAchievementResult> {
  const result: ImportAchievementResult = {
    vendorIdentifier: item.vendorIdentifier,
    referenceName: item.referenceName,
    achievementId: existingId,
    status: "failed",
    addedLocales: [],
  };

  try {
    let missing = item.localizations;
    if (existingId) {
      const present = new Set(
        (
          await retryWhenRateLimited(() =>
            fetchAchievementLocalizations(credentials, existingId)
          )
        ).map((loc) => loc.locale)
      );
      missing = missing.filter((loc) => !present.has(loc.locale));
      if (missing.length === 0) {
        return { ...result, status: "skipped" };
      }
    }

    const achievementId =
      existingId ??
      (await retryWhenRateLimited(() =>
        createAchievement(credentials, gameCenterDetailId, item)
      ));
    result.achievementId = achievementId;

    // One rejected locale must not keep the others from being saved.
    const errors: string[] = [];
    const queue = [...missing];
    await Promise.all(
      Array.from({ length: LOCALIZATION_CONCURRENCY }, async () => {
        for (let loc = queue.shift(); loc; loc = queue.shift()) {
          const localization = loc;
          try {
            await retryWhenRateLimited(() =>
              createAchievementLocalization(
                credentials,
                achievementId,
                localization
              )
            );
            result.addedLocales.push(localization.locale);
          } catch (error) {
            errors.push(
              `${localization.locale}: ${error instanceof Error ? error.message : "Failed."}`
            );
          }
        }
      })
    );

    if (errors.length > 0) {
      return { ...result, error: errors.join(" · ") };
    }
    return { ...result, status: existingId ? "completed" : "created" };
  } catch (error) {
    return {
      ...result,
      error:
        error instanceof Error ? error.message : "Failed to import achievement.",
    };
  }
}

/**
 * Creates the achievements that do not exist yet and adds missing localizations
 * to those that do, so an interrupted import can simply be run again.
 */
export async function importGameCenterAchievements(
  credentials: AppleCredentials,
  appId: string,
  items: GameCenterAchievementImportItem[]
): Promise<ImportAchievementResult[]> {
  const gameCenterDetail = await retryWhenRateLimited(() =>
    fetchGameCenterDetailForApp(credentials, appId)
  );

  if (!gameCenterDetail) {
    throw new Error(
      "Game Center is not configured for this app. Enable it in App Store Connect first."
    );
  }

  const existing = await retryWhenRateLimited(() =>
    fetchAllAchievements(credentials, gameCenterDetail.id)
  );
  const existingIds = new Map(
    existing.map((resource) => [
      getResourceAttributes(resource)?.vendorIdentifier,
      resource.id,
    ])
  );

  const results: ImportAchievementResult[] = [];
  for (const item of items) {
    results.push(
      await importAchievement(
        credentials,
        gameCenterDetail.id,
        item,
        existingIds.get(item.vendorIdentifier)
      )
    );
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
