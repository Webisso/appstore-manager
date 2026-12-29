import type {
  GameCenterAchievementImportFile,
  GameCenterAchievementImportItem,
  GameCenterAchievementSummary,
  GameCenterImportPreviewItem,
} from "./types";

export const GAME_CENTER_IMPORT_SAMPLE: GameCenterAchievementImportFile = {
  version: 1,
  achievements: [
    {
      referenceName: "First Win",
      vendorIdentifier: "com.example.game.first_win",
      points: 10,
      showBeforeEarned: true,
      repeatable: false,
      localizations: [
        {
          locale: "en-US",
          name: "First Win",
          beforeEarnedDescription: "Win your first match.",
          afterEarnedDescription: "You won your first match!",
        },
        {
          locale: "tr",
          name: "İlk Zafer",
          beforeEarnedDescription: "İlk maçını kazan.",
          afterEarnedDescription: "İlk maçını kazandın!",
        },
      ],
    },
    {
      referenceName: "Perfect Score",
      vendorIdentifier: "com.example.game.perfect_score",
      points: 50,
      showBeforeEarned: false,
      repeatable: true,
      localizations: [
        {
          locale: "en-US",
          name: "Perfect Score",
          beforeEarnedDescription: "Score 100 points in a single round.",
          afterEarnedDescription: "You scored a perfect 100!",
        },
      ],
    },
  ],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(
  obj: Record<string, unknown>,
  key: string,
  path: string
): string {
  const value = obj[key];
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${path}.${key} must be a non-empty string.`);
  }
  return value.trim();
}

function requireNumber(
  obj: Record<string, unknown>,
  key: string,
  path: string
): number {
  const value = obj[key];
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`${path}.${key} must be a non-negative number.`);
  }
  return value;
}

function optionalBoolean(
  obj: Record<string, unknown>,
  key: string,
  defaultValue: boolean
): boolean {
  const value = obj[key];
  if (value === undefined) return defaultValue;
  if (typeof value !== "boolean") {
    throw new Error(`${key} must be a boolean when provided.`);
  }
  return value;
}

function parseLocalization(
  raw: unknown,
  path: string
): GameCenterAchievementImportItem["localizations"][number] {
  if (!isRecord(raw)) {
    throw new Error(`${path} must be an object.`);
  }

  return {
    locale: requireString(raw, "locale", path),
    name: requireString(raw, "name", path),
    beforeEarnedDescription: requireString(
      raw,
      "beforeEarnedDescription",
      path
    ),
    afterEarnedDescription: requireString(raw, "afterEarnedDescription", path),
  };
}

function parseAchievementItem(
  raw: unknown,
  index: number
): GameCenterAchievementImportItem {
  const path = `achievements[${index}]`;
  if (!isRecord(raw)) {
    throw new Error(`${path} must be an object.`);
  }

  const localizationsRaw = raw.localizations;
  if (!Array.isArray(localizationsRaw) || localizationsRaw.length === 0) {
    throw new Error(`${path}.localizations must be a non-empty array.`);
  }

  const localizations = localizationsRaw.map((loc, locIndex) =>
    parseLocalization(loc, `${path}.localizations[${locIndex}]`)
  );

  const vendorIdentifier = requireString(raw, "vendorIdentifier", path);
  const seenLocales = new Set<string>();
  for (const loc of localizations) {
    if (seenLocales.has(loc.locale)) {
      throw new Error(
        `${path} has duplicate locale "${loc.locale}" in localizations.`
      );
    }
    seenLocales.add(loc.locale);
  }

  return {
    referenceName: requireString(raw, "referenceName", path),
    vendorIdentifier,
    points: requireNumber(raw, "points", path),
    showBeforeEarned: optionalBoolean(raw, "showBeforeEarned", true),
    repeatable: optionalBoolean(raw, "repeatable", false),
    localizations,
  };
}

export function parseGameCenterImportJson(
  raw: unknown
): GameCenterAchievementImportFile {
  if (!isRecord(raw)) {
    throw new Error("Import file must be a JSON object.");
  }

  const version = raw.version;
  if (version !== 1) {
    throw new Error('Import file "version" must be 1.');
  }

  const achievementsRaw = raw.achievements;
  if (!Array.isArray(achievementsRaw)) {
    throw new Error('"achievements" must be an array.');
  }

  if (achievementsRaw.length === 0) {
    throw new Error('"achievements" must contain at least one item.');
  }

  const achievements = achievementsRaw.map(parseAchievementItem);

  const vendorIds = new Set<string>();
  for (const item of achievements) {
    if (vendorIds.has(item.vendorIdentifier)) {
      throw new Error(
        `Duplicate vendorIdentifier in import file: "${item.vendorIdentifier}".`
      );
    }
    vendorIds.add(item.vendorIdentifier);
  }

  return { version: 1, achievements };
}

export function parseGameCenterImportText(text: string): GameCenterAchievementImportFile {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error("Paste JSON content to import.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error("Invalid JSON. Check syntax and try again.");
  }

  return parseGameCenterImportJson(parsed);
}

/**
 * Picks the icon named after an achievement: its full vendor identifier, or the
 * last part of it ("first_delivery" for "com.example.ach.first_delivery").
 */
export function findAchievementIcon<T extends { name: string }>(
  vendorIdentifier: string,
  files: T[]
): T | undefined {
  const stem = (file: T) => file.name.replace(/\.[^.]+$/, "").toLowerCase();
  const id = vendorIdentifier.toLowerCase();
  return (
    files.find((file) => stem(file) === id) ??
    files.find((file) => stem(file) === id.split(".").pop())
  );
}

export function buildImportPreview(
  importFile: GameCenterAchievementImportFile,
  existingAchievements: GameCenterAchievementSummary[],
  icons: Array<{ name: string }> = []
): GameCenterImportPreviewItem[] {
  const existingByVendorId = new Map(
    existingAchievements.map((a) => [a.vendorIdentifier, a])
  );

  return importFile.achievements.map((item) => {
    const existing = existingByVendorId.get(item.vendorIdentifier);
    if (existing) {
      const present = new Set(existing.localizations.map((loc) => loc.locale));
      const missing = item.localizations.filter((loc) => !present.has(loc.locale));
      const missingImages = findAchievementIcon(item.vendorIdentifier, icons)
        ? existing.localizations.filter((loc) => !loc.hasImage).length +
          missing.length
        : 0;
      const work = [
        missing.length > 0 && `${missing.length} missing locale(s)`,
        missingImages > 0 && `${missingImages} missing image(s)`,
      ].filter(Boolean);
      return {
        referenceName: item.referenceName,
        vendorIdentifier: item.vendorIdentifier,
        points: item.points,
        showBeforeEarned: item.showBeforeEarned ?? true,
        repeatable: item.repeatable ?? false,
        localizations: item.localizations,
        status: work.length > 0 ? "complete" : "skip",
        reason:
          work.length > 0
            ? `Already exists, ${work.join(" and ")} will be added.`
            : "Already exists in App Store Connect.",
      };
    }

    return {
      referenceName: item.referenceName,
      vendorIdentifier: item.vendorIdentifier,
      points: item.points,
      showBeforeEarned: item.showBeforeEarned ?? true,
      repeatable: item.repeatable ?? false,
      localizations: item.localizations,
      status: "create",
    };
  });
}
