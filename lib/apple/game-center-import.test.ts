import { describe, expect, it } from "vitest";
import {
  buildImportPreview,
  findAchievementIcon,
  parseGameCenterImportJson,
  parseGameCenterImportText,
} from "./game-center-import";
import type { GameCenterAchievementSummary } from "./types";

const validImport = {
  version: 1,
  achievements: [
    {
      referenceName: "First Win",
      vendorIdentifier: "com.example.first_win",
      points: 10,
      showBeforeEarned: true,
      repeatable: false,
      localizations: [
        {
          locale: "en-US",
          name: "First Win",
          beforeEarnedDescription: "Win once.",
          afterEarnedDescription: "You won!",
        },
      ],
    },
  ],
} as const;

describe("parseGameCenterImportJson", () => {
  it("parses a valid import file", () => {
    const result = parseGameCenterImportJson(validImport);
    expect(result.version).toBe(1);
    expect(result.achievements).toHaveLength(1);
    expect(result.achievements[0].vendorIdentifier).toBe("com.example.first_win");
  });

  it("rejects invalid version", () => {
    expect(() =>
      parseGameCenterImportJson({ ...validImport, version: 2 })
    ).toThrow(/version.*must be 1/i);
  });

  it("rejects duplicate vendor identifiers", () => {
    expect(() =>
      parseGameCenterImportJson({
        version: 1,
        achievements: [
          validImport.achievements[0],
          validImport.achievements[0],
        ],
      })
    ).toThrow(/duplicate vendorIdentifier/i);
  });

  it("rejects empty localizations", () => {
    expect(() =>
      parseGameCenterImportJson({
        version: 1,
        achievements: [{ ...validImport.achievements[0], localizations: [] }],
      })
    ).toThrow(/localizations must be a non-empty array/i);
  });
});

describe("parseGameCenterImportText", () => {
  it("parses JSON text", () => {
    const result = parseGameCenterImportText(JSON.stringify(validImport));
    expect(result.achievements[0].referenceName).toBe("First Win");
  });

  it("rejects invalid JSON", () => {
    expect(() => parseGameCenterImportText("{ broken")).toThrow(/invalid json/i);
  });
});

describe("buildImportPreview", () => {
  const existing: GameCenterAchievementSummary[] = [
    {
      id: "ach-1",
      referenceName: "Existing",
      vendorIdentifier: "com.example.first_win",
      points: 5,
      showBeforeEarned: true,
      repeatable: false,
      localizations: [
        {
          locale: "en-US",
          name: "First Win",
          beforeEarnedDescription: "Win once.",
          afterEarnedDescription: "You won!",
        },
      ],
    },
  ];

  it("marks new achievements for creation", () => {
    const preview = buildImportPreview(parseGameCenterImportJson(validImport), []);
    expect(preview[0].status).toBe("create");
  });

  it("skips achievements that already exist", () => {
    const preview = buildImportPreview(
      parseGameCenterImportJson(validImport),
      existing
    );
    expect(preview[0].status).toBe("skip");
    expect(preview[0].reason).toMatch(/already exists/i);
  });

  it("completes achievements that exist without all their locales", () => {
    const preview = buildImportPreview(parseGameCenterImportJson(validImport), [
      { ...existing[0], localizations: [] },
    ]);
    expect(preview[0].status).toBe("complete");
    expect(preview[0].reason).toMatch(/1 missing locale/i);
  });

  it("completes finished achievements that only lack an image", () => {
    const parsed = parseGameCenterImportJson(validImport);
    const icons = [{ name: "com.example.first_win.png" }];
    const preview = buildImportPreview(parsed, existing, icons);
    expect(preview[0].status).toBe("complete");
    expect(preview[0].reason).toMatch(/1 missing image/i);

    const withImage = [
      {
        ...existing[0],
        localizations: [{ ...existing[0].localizations[0], hasImage: true }],
      },
    ];
    expect(buildImportPreview(parsed, withImage, icons)[0].status).toBe("skip");
  });
});

describe("findAchievementIcon", () => {
  it("matches the full identifier first, then its last part", () => {
    const short = { name: "first_win.png" };
    const full = { name: "com.example.first_win.PNG" };
    expect(findAchievementIcon("com.example.first_win", [short, full])).toBe(full);
    expect(findAchievementIcon("com.example.first_win", [short])).toBe(short);
    expect(findAchievementIcon("com.example.win", [short, full])).toBeUndefined();
  });
});
