import { describe, expect, it } from "vitest";
import type { GameCenterAchievementSummary } from "@/lib/apple/types";
import {
  buildAchievementTransferPlan,
  toPlayPoints,
  totalPlayPoints,
} from "./achievement-transfer";

function achievement(
  overrides: Partial<GameCenterAchievementSummary> = {}
): GameCenterAchievementSummary {
  return {
    id: "1",
    referenceName: "First Win",
    vendorIdentifier: "first_win",
    points: 10,
    showBeforeEarned: true,
    repeatable: false,
    localizations: [
      {
        locale: "en-US",
        name: "First Win",
        beforeEarnedDescription: "Win a game.",
        afterEarnedDescription: "You won a game.",
      },
      {
        locale: "tr",
        name: "İlk Galibiyet",
        beforeEarnedDescription: "",
        afterEarnedDescription: "Bir oyun kazandın.",
      },
    ],
    ...overrides,
  };
}

describe("toPlayPoints", () => {
  it("rounds to a multiple of 5 within Play's range", () => {
    expect(toPlayPoints(10)).toBe(10);
    expect(toPlayPoints(12)).toBe(10);
    expect(toPlayPoints(13)).toBe(15);
    expect(toPlayPoints(1)).toBe(5);
    expect(toPlayPoints(0)).toBe(5);
  });
});

describe("buildAchievementTransferPlan", () => {
  it("maps locales and prefers the before-earned description", () => {
    const [item] = buildAchievementTransferPlan([achievement()], []);
    expect(item.draft).toEqual({
      names: [
        { locale: "en-US", value: "First Win" },
        { locale: "tr-TR", value: "İlk Galibiyet" },
      ],
      descriptions: [
        { locale: "en-US", value: "Win a game." },
        { locale: "tr-TR", value: "Bir oyun kazandın." },
      ],
      points: 10,
      hidden: false,
    });
    expect(item.warnings).toEqual([]);
    expect(item.existingId).toBeUndefined();
  });

  it("hides achievements Game Center does not show before they are earned", () => {
    const [item] = buildAchievementTransferPlan(
      [achievement({ showBeforeEarned: false })],
      []
    );
    expect(item.draft.hidden).toBe(true);
  });

  it("finds an achievement Google Play already has by its name", () => {
    const [item] = buildAchievementTransferPlan(
      [achievement()],
      [
        {
          id: "CgkI1",
          names: [{ locale: "tr-TR", value: "ilk galibiyet " }],
          points: 10,
        },
      ]
    );
    expect(item.existingId).toBe("CgkI1");
  });

  it("does not match the same name in another language", () => {
    const [item] = buildAchievementTransferPlan(
      [achievement()],
      [{ id: "CgkI1", names: [{ locale: "de-DE", value: "First Win" }], points: 5 }]
    );
    expect(item.existingId).toBeUndefined();
  });

  it("warns about changed points, repeatable and unsupported locales", () => {
    const [item] = buildAchievementTransferPlan(
      [
        achievement({
          points: 12,
          repeatable: true,
          localizations: [
            ...achievement().localizations,
            {
              locale: "xx-YY",
              name: "?",
              beforeEarnedDescription: "?",
              afterEarnedDescription: "?",
            },
          ],
        }),
      ],
      []
    );
    expect(item.warnings).toEqual([
      "12 points become 10",
      "Can be earned once on Google Play",
      "Not on Google Play: xx-YY",
    ]);
  });

  it("keeps the primary locale when two locales share a Play language", () => {
    const [item] = buildAchievementTransferPlan(
      [
        achievement({
          localizations: [
            {
              locale: "zh-Hans",
              name: "A",
              beforeEarnedDescription: "a",
              afterEarnedDescription: "a",
            },
            {
              locale: "zh-CN",
              name: "B",
              beforeEarnedDescription: "b",
              afterEarnedDescription: "b",
            },
          ],
        }),
      ],
      [],
      "zh-CN"
    );
    expect(item.draft.names).toEqual([{ locale: "zh-CN", value: "B" }]);
  });

  it("shortens names over 100 characters", () => {
    const [item] = buildAchievementTransferPlan(
      [
        achievement({
          localizations: [
            {
              locale: "en-US",
              name: "word ".repeat(30),
              beforeEarnedDescription: "d",
              afterEarnedDescription: "d",
            },
          ],
        }),
      ],
      []
    );
    expect(item.draft.names[0].value.length).toBeLessThanOrEqual(100);
    expect(item.warnings).toEqual(["Text shortened in en-US"]);
  });

  it("leaves out archived achievements and blocks nameless ones", () => {
    const plan = buildAchievementTransferPlan(
      [
        achievement({ archived: true }),
        achievement({ vendorIdentifier: "empty", localizations: [] }),
      ],
      []
    );
    expect(plan).toHaveLength(1);
    expect(plan[0].blocked).toBeDefined();
  });
});

describe("totalPlayPoints", () => {
  it("adds the new points to what Google Play already holds", () => {
    const plan = buildAchievementTransferPlan([achievement()], []);
    expect(totalPlayPoints(plan, [{ id: "x", names: [], points: 990 }])).toBe(
      1000
    );
  });
});
