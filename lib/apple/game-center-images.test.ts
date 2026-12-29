import sharp from "sharp";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { uploadMissingAchievementImages } from "./game-center-images";

vi.mock("./auth", () => ({ generateAppleJwt: async () => "token" }));

const CREDENTIALS = { issuerId: "i", keyId: "k", privateKey: "p" };
const calls: string[] = [];
const uploads: Buffer[] = [];
let rejectLocalization: string | undefined;

function localization(id: string, state?: string) {
  return {
    type: "gameCenterAchievementLocalizations",
    id,
    attributes: { locale: id },
    relationships: {
      gameCenterAchievementImage: {
        data: state
          ? { type: "gameCenterAchievementImages", id: `img-${id}` }
          : null,
      },
    },
  };
}

beforeEach(() => {
  calls.length = 0;
  uploads.length = 0;
  rejectLocalization = undefined;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const method = init?.method ?? "GET";
    if (url.hostname === "upload.test") {
      uploads.push(Buffer.from(init?.body as Uint8Array));
      return new Response(null, { status: 200 });
    }
    calls.push(`${method} ${url.pathname.replace("/v1", "")}`);
    if (method === "GET") {
      expect(url.searchParams.get("include")).toBe("gameCenterAchievementImage");
      return Response.json({
        data: [
          localization("en-US", "COMPLETE"),
          localization("tr"),
          localization("de-DE", "AWAITING_UPLOAD"),
        ],
        included: [
          ["en-US", "COMPLETE"],
          ["de-DE", "AWAITING_UPLOAD"],
        ].map(([id, state]) => ({
          type: "gameCenterAchievementImages",
          id: `img-${id}`,
          attributes: { assetDeliveryState: { state } },
        })),
      });
    }
    if (method === "POST") {
      const { data } = JSON.parse(String(init?.body));
      const target =
        data.relationships.gameCenterAchievementLocalization.data.id;
      if (target === rejectLocalization) {
        return Response.json({ errors: [{ detail: "Nope" }] }, { status: 409 });
      }
      return Response.json({
        data: {
          type: "gameCenterAchievementImages",
          id: `new-${target}`,
          attributes: {
            uploadOperations: [
              {
                method: "PUT",
                url: "https://upload.test/x",
                offset: 0,
                length: data.attributes.fileSize,
              },
            ],
          },
        },
      });
    }
    return method === "DELETE"
      ? new Response(null, { status: 204 })
      : Response.json({ data: {} });
  });
});

afterEach(() => vi.unstubAllGlobals());

const icon = (size: number, channels: 3 | 4) =>
  sharp({
    create: { width: size, height: size, channels, background: "#ff0000" },
  })
    .png()
    .toBuffer();

const run = (input: Buffer) =>
  uploadMissingAchievementImages(CREDENTIALS, "ach", "a.png", input);

it("fills missing and unfinished images and leaves finished ones alone", async () => {
  const input = await icon(1024, 3);
  const result = await run(input);

  expect(result.uploaded.sort()).toEqual(["de-DE", "tr"]);
  expect(result).toMatchObject({ remaining: 0, errors: [] });
  expect(calls.filter((call) => call.startsWith("DELETE"))).toEqual([
    "DELETE /gameCenterAchievementImages/img-de-DE",
  ]);
  expect(calls).toContain("PATCH /gameCenterAchievementImages/new-tr");
  expect(uploads.every((upload) => upload.equals(input))).toBe(true);
});

it("converts other sizes to an opaque 1024x1024 image", async () => {
  await run(await icon(500, 4));
  const meta = await sharp(uploads[0]).metadata();
  expect([meta.width, meta.height, meta.hasAlpha]).toEqual([1024, 1024, false]);
});

it("keeps going when one language is rejected", async () => {
  rejectLocalization = "tr";
  const result = await run(await icon(1024, 3));
  expect(result.uploaded).toEqual(["de-DE"]);
  expect(result.errors).toEqual(["tr: Nope"]);
});
