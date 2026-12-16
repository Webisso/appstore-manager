import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publishTransfer, stageLocale } from "./transfer-edit";

vi.mock("./auth", async (original) => ({
  ...(await original<typeof import("./auth")>()),
  getGoogleAccessToken: async () => "token",
}));

const CREDENTIALS = {
  serviceAccountJson: JSON.stringify({ client_email: "a@b", private_key: "k" }),
};
const LISTING = {
  language: "tr-TR",
  title: "T",
  shortDescription: "S",
  fullDescription: "F",
};
const calls: string[] = [];
let assetStatus = 200;
let commitErrors: string[] = [];

beforeEach(async () => {
  calls.length = 0;
  assetStatus = 200;
  commitErrors = [];
  const png = await sharp({
    create: { width: 1206, height: 2622, channels: 3, background: "#123456" },
  })
    .png()
    .toBuffer();

  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    if (url.hostname.endsWith("mzstatic.com")) {
      return new Response(new Uint8Array(png), {
        status: assetStatus,
        headers: { "Content-Type": "image/png" },
      });
    }
    const path = url.pathname.split("/edits/")[1];
    const upload = url.pathname.startsWith("/upload/") ? "UPLOAD " : "";
    calls.push(`${upload}${init?.method} ${path}${path.includes(":") ? url.search : ""}`);
    if (path.includes(":commit") && commitErrors.length > 0) {
      return Response.json(
        { error: { message: commitErrors.shift() } },
        { status: 400 }
      );
    }
    return Response.json({});
  });
});
afterEach(() => vi.unstubAllGlobals());

const payload = {
  language: "tr-TR",
  listing: LISTING,
  phoneUrls: ["https://a.mzstatic.com/1.png", "https://a.mzstatic.com/2.png"],
  tabletUrls: [],
};

describe("stageLocale", () => {
  it("writes the text first, then replaces the images in order", async () => {
    const result = await stageLocale(CREDENTIALS, "com.x", "e1", payload, "original");
    expect(result.images).toBe(2);
    expect(calls).toEqual([
      "PUT e1/listings/tr-TR",
      "DELETE e1/listings/tr-TR/phoneScreenshots",
      "UPLOAD POST e1/listings/tr-TR/phoneScreenshots",
      "UPLOAD POST e1/listings/tr-TR/phoneScreenshots",
    ]);
  });

  it("leaves the edit alone when an image cannot be downloaded", async () => {
    assetStatus = 404;
    await expect(
      stageLocale(CREDENTIALS, "com.x", "e1", payload, "original")
    ).rejects.toMatchObject({ touched: false });
    expect(calls).toEqual([]);
  });

  it("refuses images outside Apple's CDN", async () => {
    await expect(
      stageLocale(
        CREDENTIALS,
        "com.x",
        "e1",
        { ...payload, phoneUrls: ["https://evil.test/1.png"] },
        "original"
      )
    ).rejects.toThrow(/Only App Store Connect/);
  });
});

describe("publishTransfer", () => {
  it("never cancels a running review", async () => {
    commitErrors = ["You already have changes in review."];
    await expect(publishTransfer(CREDENTIALS, "com.x", "e1")).rejects.toThrow(
      /in review/
    );
    expect(calls).toEqual([
      "POST e1:commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW",
    ]);
  });

  it("falls back to manual review when Play asks for it", async () => {
    commitErrors = [
      "Changes cannot be sent for review automatically. Please set the query parameter changesNotSentForReview to true.",
    ];
    const result = await publishTransfer(CREDENTIALS, "com.x", "e1");
    expect(result.needsManualReview).toBe(true);
    expect(calls[1]).toContain("changesNotSentForReview=true");
  });
});
