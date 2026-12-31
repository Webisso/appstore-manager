import type {
  PlayAchievementDraft,
  PlayAchievementSummary,
  PlayLocalizedText,
} from "./achievement-transfer";
import { publisherFetch } from "./publisher";
import { withRetry } from "./transfer-edit";
import type { GooglePlayCredentials } from "./types";

/** Play Games Services Publishing API; it takes the Play Developer scope. */
const GAMES_CONFIG_BASE =
  "https://gamesconfiguration.googleapis.com/games/v1configuration";
const PAGE_SIZE = 200;

interface LocalizedStringBundle {
  translations?: Array<{ locale?: string; value?: string }>;
}

interface AchievementConfigurationDetail {
  name?: LocalizedStringBundle;
  description?: LocalizedStringBundle;
  pointValue?: number;
}

interface AchievementConfiguration {
  id?: string;
  draft?: AchievementConfigurationDetail;
  published?: AchievementConfigurationDetail;
}

function toBundle(texts: PlayLocalizedText[]) {
  return {
    kind: "gamesConfiguration#localizedStringBundle",
    translations: texts.map((text) => ({
      kind: "gamesConfiguration#localizedString",
      locale: text.locale,
      value: text.value,
    })),
  };
}

function fromBundle(bundle: LocalizedStringBundle | undefined): PlayLocalizedText[] {
  return (bundle?.translations ?? []).flatMap((text) =>
    text.locale && text.value
      ? [{ locale: text.locale, value: text.value }]
      : []
  );
}

function achievementsPath(applicationId: string): string {
  return `${GAMES_CONFIG_BASE}/applications/${encodeURIComponent(applicationId)}/achievements`;
}

/** Every achievement of the project, published or still a draft. */
export async function fetchPlayAchievements(
  credentials: GooglePlayCredentials,
  applicationId: string
): Promise<PlayAchievementSummary[]> {
  const all: PlayAchievementSummary[] = [];
  let pageToken: string | undefined;

  do {
    const page = await withRetry(() =>
      publisherFetch<{
        items?: AchievementConfiguration[];
        nextPageToken?: string;
      }>(credentials, achievementsPath(applicationId), {
        searchParams: { maxResults: PAGE_SIZE, pageToken },
      })
    );
    for (const item of page?.items ?? []) {
      if (!item.id) continue;
      // Unpublished edits live in the draft; that is what Play Console shows.
      const detail = item.draft ?? item.published;
      all.push({
        id: item.id,
        names: fromBundle(detail?.name),
        points: detail?.pointValue ?? 0,
      });
    }
    pageToken = page?.nextPageToken;
  } while (pageToken);

  return all;
}

/** Creates the achievement as a draft and returns the ID Google gave it. */
export async function createPlayAchievement(
  credentials: GooglePlayCredentials,
  applicationId: string,
  draft: PlayAchievementDraft
): Promise<string> {
  const created = await withRetry(() =>
    publisherFetch<AchievementConfiguration>(
      credentials,
      achievementsPath(applicationId),
      {
        method: "POST",
        body: {
          kind: "gamesConfiguration#achievementConfiguration",
          achievementType: "STANDARD",
          initialState: draft.hidden ? "HIDDEN" : "REVEALED",
          draft: {
            kind: "gamesConfiguration#achievementConfigurationDetail",
            name: toBundle(draft.names),
            description: toBundle(draft.descriptions),
            pointValue: draft.points,
          },
        },
      }
    )
  );
  if (!created?.id) {
    throw new Error("Google Play created the achievement but returned no ID.");
  }
  return created.id;
}
