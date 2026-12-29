import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppleApiClientError, appleFetch } from "./client";
import { importGameCenterAchievements } from "./game-center";
import type { GameCenterAchievementImportItem } from "./types";

vi.mock("./client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./client")>()),
  appleFetch: vi.fn(),
}));

const credentials = { issuerId: "i", keyId: "k", privateKey: "p" };

function item(id: string, locales: string[]): GameCenterAchievementImportItem {
  return {
    referenceName: id,
    vendorIdentifier: id,
    points: 5,
    localizations: locales.map((locale) => ({
      locale,
      name: id,
      beforeEarnedDescription: "Before.",
      afterEarnedDescription: "After!",
    })),
  };
}

/** A small stand-in for App Store Connect: achievement id -> its locales. */
let store: Map<string, string[]>;
let rejectLocale: ((locale: string) => Error | undefined) | undefined;

beforeEach(() => {
  store = new Map();
  rejectLocale = undefined;
  vi.mocked(appleFetch).mockImplementation(async (_c, path, options) => {
    if (path === "/apps/app/gameCenterDetail") return { data: { id: "gc" } };
    if (path === "/gameCenterDetails/gc/gameCenterAchievements") {
      return {
        data: [...store.keys()].map((id) => ({
          id,
          attributes: { vendorIdentifier: id },
        })),
      };
    }
    const existing = path.match(/^\/gameCenterAchievements\/(.+)\/localizations$/);
    if (existing) {
      return {
        data: store
          .get(existing[1])!
          .map((locale) => ({ id: locale, attributes: { locale } })),
      };
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data = (options?.body as any).data;
    if (path === "/gameCenterAchievements") {
      const id = data.attributes.vendorIdentifier;
      store.set(id, []);
      return { data: { id } };
    }
    const error = rejectLocale?.(data.attributes.locale);
    if (error) throw error;
    store
      .get(data.relationships.gameCenterAchievement.data.id)!
      .push(data.attributes.locale);
    return {};
  });
});

afterEach(() => {
  vi.useRealTimers();
});

const run = (items: GameCenterAchievementImportItem[]) =>
  importGameCenterAchievements(credentials, "app", items);

describe("importGameCenterAchievements", () => {
  it("creates an achievement with all its locales", async () => {
    const locales = ["en-US", "tr", "ja", "ko", "sv", "th"];
    const [result] = await run([item("a", locales)]);
    expect(result.status).toBe("created");
    expect(store.get("a")!.sort()).toEqual([...locales].sort());
  });

  it("adds only the missing locales to an existing achievement", async () => {
    store.set("a", ["en-US"]);
    const [result] = await run([item("a", ["en-US", "tr"])]);
    expect(result.status).toBe("completed");
    expect(result.addedLocales).toEqual(["tr"]);
    expect(store.get("a")).toEqual(["en-US", "tr"]);
  });

  it("skips an achievement that is complete", async () => {
    store.set("a", ["en-US"]);
    const [result] = await run([item("a", ["en-US"])]);
    expect(result.status).toBe("skipped");
  });

  it("saves the other locales when one is rejected, and a second run finishes it", async () => {
    rejectLocale = (locale) =>
      locale === "tr" ? new AppleApiClientError("Nope", 409) : undefined;
    const [first] = await run([item("a", ["en-US", "tr", "ja"])]);
    expect(first.status).toBe("failed");
    expect(first.error).toBe("tr: Nope");
    expect(store.get("a")).toEqual(["en-US", "ja"]);

    rejectLocale = undefined;
    const [second] = await run([item("a", ["en-US", "tr", "ja"])]);
    expect(second.status).toBe("completed");
    expect(store.get("a")).toEqual(["en-US", "ja", "tr"]);
  });

  it("waits and tries again when Apple limits the rate", async () => {
    vi.useFakeTimers();
    let limited = 1;
    rejectLocale = () =>
      limited-- > 0 ? new AppleApiClientError("Slow down", 429) : undefined;
    const pending = run([item("a", ["en-US"])]);
    await vi.runAllTimersAsync();
    expect((await pending)[0].status).toBe("created");
  });
});
