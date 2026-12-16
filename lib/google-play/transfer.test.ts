import { describe, expect, it } from "vitest";
import type { AppScreenshotSetDetail } from "@/lib/apple/types";
import {
  buildTransferPlan,
  findAppleTerms,
  pickScreenshotUrls,
  toLargeIconUrl,
  toPlayLanguage,
  truncateText,
  type TransferOptions,
  type TransferSource,
} from "./transfer";

function set(
  deviceCategory: "iphone" | "ipad",
  count: number,
  width: number,
  height: number,
  tag = deviceCategory
): AppScreenshotSetDetail {
  return {
    id: tag,
    displayType: tag,
    displayLabel: tag,
    deviceCategory,
    screenshots: Array.from({ length: count }, (_, i) => ({
      id: `${tag}-${i}`,
      imageUrl: `https://a.mzstatic.com/${tag}-${i}.png`,
      width,
      height,
    })),
  };
}

const OPTIONS: TransferOptions = {
  text: true,
  phone: true,
  tablet: true,
  icon: true,
  phoneFit: "original",
};

const SOURCE: TransferSource = {
  appName: "Demo",
  primaryLocale: "en-US",
  iconUrl: "https://a.mzstatic.com/icon/120x120bb.png",
  localizations: [
    { locale: "tr", name: "Demo TR", subtitle: "Kısa", description: "Uzun" },
    { locale: "en-US", name: "Demo", subtitle: "Short", description: "Long" },
    { locale: "or-IN", name: "X", subtitle: "Y", description: "Z" },
    { locale: "fr-FR", name: "Demo FR" },
  ],
  screenshots: {
    "en-US": [set("iphone", 10, 1206, 2622), set("ipad", 4, 2064, 2752)],
  },
};

const TARGET = { defaultLanguage: "en-US", listings: [] };

describe("toPlayLanguage", () => {
  it.each([
    ["ar-SA", "ar"],
    ["cs", "cs-CZ"],
    ["de-DE", "de-DE"],
    ["en-GB", "en-GB"],
    ["es-ES", "es-ES"],
    ["es-MX", "es-419"],
    ["he", "iw-IL"],
    ["ja", "ja-JP"],
    ["ms", "ms"],
    ["no", "no-NO"],
    ["pt-BR", "pt-BR"],
    ["sl-SI", "sl"],
    ["tr", "tr-TR"],
    ["ur-PK", "ur"],
    ["vi", "vi"],
    ["zh-Hans", "zh-CN"],
    ["zh-Hant", "zh-TW"],
  ])("maps %s to %s", (apple, play) => {
    expect(toPlayLanguage(apple)).toBe(play);
  });

  it("returns null for languages Play does not list", () => {
    expect(toPlayLanguage("or-IN")).toBeNull();
  });
});

describe("text helpers", () => {
  it("truncates within the limit at a word boundary", () => {
    expect(truncateText("hello world again", 14)).toBe("hello world…");
    expect(truncateText("short", 14)).toBe("short");
    expect(truncateText("日本語のとても長いタイトル", 8)).toHaveLength(8);
  });

  it("finds Apple wording, but not inside other words", () => {
    expect(findAppleTerms("Pineapple curios", "for iPhone", "IPHONE, Apple ID")).toEqual([
      "iPhone",
      "Apple ID",
    ]);
  });

  it("requests a larger icon", () => {
    expect(toLargeIconUrl("https://a.mzstatic.com/x/120x120bb.png")).toBe(
      "https://a.mzstatic.com/x/1024x1024bb.png"
    );
  });
});

describe("pickScreenshotUrls", () => {
  it("uses the highest resolution set of the device", () => {
    const urls = pickScreenshotUrls(
      [set("iphone", 1, 750, 1334, "small" as "iphone"), set("iphone", 2, 1206, 2622)],
      "iphone"
    );
    expect(urls).toHaveLength(2);
  });
});

describe("buildTransferPlan", () => {
  it("puts the default language first with its icon and max 8 phone shots", () => {
    const [first] = buildTransferPlan(SOURCE, TARGET, OPTIONS);
    expect(first.language).toBe("en-US");
    expect(first.phoneUrls).toHaveLength(8);
    expect(first.tabletUrls).toHaveLength(4);
    expect(first.iconUrl).toBe(SOURCE.iconUrl);
    expect(first.listing).toMatchObject({
      title: "Demo",
      shortDescription: "Short",
      fullDescription: "Long",
    });
  });

  it("blocks unsupported languages and locales without a description", () => {
    const plan = buildTransferPlan(SOURCE, TARGET, OPTIONS);
    const blocked = plan.filter((item) => item.blocked).map((i) => i.appleLocale);
    expect(blocked).toEqual(["or-IN", "fr-FR"]);
  });

  it("copies primary screenshots only when the default languages differ", () => {
    const shots = (defaultLanguage: string) =>
      buildTransferPlan(SOURCE, { ...TARGET, defaultLanguage }, OPTIONS).find(
        (item) => item.language === "tr-TR"
      )!.phoneUrls.length;
    expect(shots("en-US")).toBe(0);
    expect(shots("tr-TR")).toBe(8);
  });

  it("keeps the promo video and flags overwritten text", () => {
    const [first] = buildTransferPlan(
      SOURCE,
      {
        ...TARGET,
        listings: [
          {
            language: "en-US",
            title: "Old",
            shortDescription: "Old",
            fullDescription: "",
            video: "https://youtu.be/x",
          },
        ],
      },
      OPTIONS
    );
    expect(first.overwrites).toBe(true);
    expect(first.listing?.video).toBe("https://youtu.be/x");
  });

  it("needs an existing listing when texts are off", () => {
    const plan = buildTransferPlan(SOURCE, TARGET, { ...OPTIONS, text: false });
    expect(plan[0].blocked).toMatch(/No Play listing/);
  });
});
