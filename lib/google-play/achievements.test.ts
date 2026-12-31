import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPlayAchievement, fetchPlayAchievements } from "./achievements";

vi.mock("./auth", async (original) => ({
  ...(await original<typeof import("./auth")>()),
  getGoogleAccessToken: async () => "token",
}));

const CREDENTIALS = {
  serviceAccountJson: JSON.stringify({ client_email: "a@b", private_key: "k" }),
};
const requests: Array<{ method: string; url: URL; body?: unknown }> = [];
let responses: Response[] = [];

beforeEach(() => {
  requests.length = 0;
  responses = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    requests.push({
      method: init?.method ?? "GET",
      url: new URL(input),
      body: init?.body ? JSON.parse(init.body as string) : undefined,
    });
    return responses.shift() ?? Response.json({});
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchPlayAchievements", () => {
  it("reads every page and prefers the draft over the published data", async () => {
    responses = [
      Response.json({
        items: [
          {
            id: "a",
            draft: {
              name: { translations: [{ locale: "en-US", value: "New" }] },
              pointValue: 15,
            },
            published: {
              name: { translations: [{ locale: "en-US", value: "Old" }] },
              pointValue: 10,
            },
          },
        ],
        nextPageToken: "next",
      }),
      Response.json({
        items: [
          {
            id: "b",
            published: {
              name: { translations: [{ locale: "tr-TR", value: "Eski" }] },
              pointValue: 5,
            },
          },
        ],
      }),
    ];

    expect(await fetchPlayAchievements(CREDENTIALS, "123")).toEqual([
      { id: "a", names: [{ locale: "en-US", value: "New" }], points: 15 },
      { id: "b", names: [{ locale: "tr-TR", value: "Eski" }], points: 5 },
    ]);
    expect(requests.map((r) => r.url.pathname)).toEqual([
      "/games/v1configuration/applications/123/achievements",
      "/games/v1configuration/applications/123/achievements",
    ]);
    expect(requests[1].url.searchParams.get("pageToken")).toBe("next");
  });

  it("returns nothing for a project without achievements", async () => {
    expect(await fetchPlayAchievements(CREDENTIALS, "123")).toEqual([]);
  });
});

describe("createPlayAchievement", () => {
  it("posts a standard draft and returns the new ID", async () => {
    responses = [Response.json({ id: "CgkI1" })];

    const id = await createPlayAchievement(CREDENTIALS, "123", {
      names: [{ locale: "en-US", value: "First Win" }],
      descriptions: [{ locale: "en-US", value: "Win a game." }],
      points: 10,
      hidden: true,
    });

    expect(id).toBe("CgkI1");
    expect(requests[0].method).toBe("POST");
    expect(requests[0].body).toMatchObject({
      achievementType: "STANDARD",
      initialState: "HIDDEN",
      draft: {
        name: { translations: [{ locale: "en-US", value: "First Win" }] },
        description: {
          translations: [{ locale: "en-US", value: "Win a game." }],
        },
        pointValue: 10,
      },
    });
  });

  it("passes Google's error message on", async () => {
    responses = [
      Response.json({ error: { message: "Invalid locale" } }, { status: 400 }),
    ];
    await expect(
      createPlayAchievement(CREDENTIALS, "123", {
        names: [{ locale: "xx", value: "A" }],
        descriptions: [],
        points: 5,
        hidden: false,
      })
    ).rejects.toThrow("Invalid locale");
  });
});
