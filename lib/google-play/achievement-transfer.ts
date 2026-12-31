import type { GameCenterAchievementSummary } from "@/lib/apple/types";
import { toPlayLanguage, truncateText } from "./transfer";

/** Play Console limits for an achievement. */
export const PLAY_ACHIEVEMENT_LIMITS = {
  name: 100,
  description: 500,
  pointStep: 5,
  minPoints: 5,
  maxPoints: 200,
  totalPoints: 1000,
} as const;

export interface PlayLocalizedText {
  locale: string;
  value: string;
}

/** What is sent to Google Play to create one achievement. */
export interface PlayAchievementDraft {
  names: PlayLocalizedText[];
  descriptions: PlayLocalizedText[];
  points: number;
  /** Hidden achievements stay secret until the player earns them. */
  hidden: boolean;
}

/** An achievement that already exists in the Play Games Services project. */
export interface PlayAchievementSummary {
  id: string;
  names: PlayLocalizedText[];
  points: number;
}

export interface AchievementTransferItem {
  /** Game Center achievement ID, the one the game code uses. */
  vendorIdentifier: string;
  referenceName: string;
  draft: PlayAchievementDraft;
  /** Set when Google Play already has an achievement with the same name. */
  existingId?: string;
  warnings: string[];
  /** Set when this achievement cannot be transferred at all. */
  blocked?: string;
}

/** Game Center allows any value up to 100; Play wants multiples of 5. */
export function toPlayPoints(points: number): number {
  const { pointStep, minPoints, maxPoints } = PLAY_ACHIEVEMENT_LIMITS;
  const rounded = Math.round(points / pointStep) * pointStep;
  return Math.min(maxPoints, Math.max(minPoints, rounded));
}

/** Lowercased by the language's own rules: Turkish İ and I are not i and ı elsewhere. */
function nameKey(text: PlayLocalizedText): string {
  const value = text.value.trim().normalize("NFC");
  let lowered: string;
  try {
    lowered = value.toLocaleLowerCase(text.locale);
  } catch {
    lowered = value.toLowerCase();
  }
  return `${text.locale.toLowerCase()}\n${lowered}`;
}

function clean(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

/**
 * Game Center has a description for before and one for after earning; Play
 * shows a single one, so the one players read while chasing it is used.
 */
export function buildAchievementTransferPlan(
  achievements: GameCenterAchievementSummary[],
  existing: PlayAchievementSummary[],
  primaryLocale?: string
): AchievementTransferItem[] {
  const existingByName = new Map<string, string>();
  for (const achievement of existing) {
    for (const name of achievement.names) {
      existingByName.set(nameKey(name), achievement.id);
    }
  }

  return achievements
    .filter((achievement) => !achievement.archived)
    .map((achievement): AchievementTransferItem => {
      const draft: PlayAchievementDraft = {
        names: [],
        descriptions: [],
        points: toPlayPoints(achievement.points),
        hidden: !achievement.showBeforeEarned,
      };
      const item: AchievementTransferItem = {
        vendorIdentifier: achievement.vendorIdentifier,
        referenceName: achievement.referenceName,
        draft,
        warnings: [],
      };

      // The primary locale goes first so it wins a shared Play language.
      const localizations = [...achievement.localizations].sort(
        (a, b) =>
          Number(b.locale === primaryLocale) -
          Number(a.locale === primaryLocale)
      );
      const unsupported: string[] = [];
      const shortened: string[] = [];
      const used = new Set<string>();

      for (const loc of localizations) {
        const name = clean(loc.name);
        if (!name) continue;
        const locale = toPlayLanguage(loc.locale);
        if (!locale) {
          unsupported.push(loc.locale);
          continue;
        }
        if (used.has(locale)) continue;
        used.add(locale);

        const description =
          clean(loc.beforeEarnedDescription) ||
          clean(loc.afterEarnedDescription);
        if (
          name.length > PLAY_ACHIEVEMENT_LIMITS.name ||
          description.length > PLAY_ACHIEVEMENT_LIMITS.description
        ) {
          shortened.push(locale);
        }
        draft.names.push({
          locale,
          value: truncateText(name, PLAY_ACHIEVEMENT_LIMITS.name),
        });
        if (description) {
          draft.descriptions.push({
            locale,
            value: truncateText(
              description,
              PLAY_ACHIEVEMENT_LIMITS.description
            ),
          });
        }
      }

      if (draft.names.length === 0) {
        return { ...item, blocked: "No name in a language Google Play supports" };
      }

      item.existingId = draft.names
        .map((name) => existingByName.get(nameKey(name)))
        .find(Boolean);

      if (draft.points !== achievement.points) {
        item.warnings.push(
          `${achievement.points} points become ${draft.points}`
        );
      }
      if (achievement.repeatable) {
        item.warnings.push("Can be earned once on Google Play");
      }
      if (shortened.length > 0) {
        item.warnings.push(`Text shortened in ${shortened.join(", ")}`);
      }
      if (unsupported.length > 0) {
        item.warnings.push(`Not on Google Play: ${unsupported.join(", ")}`);
      }
      return item;
    });
}

/** Points Google Play would hold once `items` are added to what is there. */
export function totalPlayPoints(
  items: AchievementTransferItem[],
  existing: PlayAchievementSummary[]
): number {
  return (
    existing.reduce((total, achievement) => total + achievement.points, 0) +
    items.reduce((total, item) => total + item.draft.points, 0)
  );
}
