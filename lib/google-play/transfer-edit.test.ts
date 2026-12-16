import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReviewInProgressError, transferLocale } from "./transfer-edit";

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
let editCount = 0;

beforeEach(async () => {
  calls.length = 0;
  assetStatus = 200;
  commitErrors = [];
  editCount = 0;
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
    if (!path) {
      calls.push("INSERT");
      return Response.json({ id: `e${++editCount}` });
    }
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

const run = (overrides = {}, replaceReview = false) =>
  transferLocale(CREDENTIALS, "com.x", { ...payload, ...overrides }, {
    phoneFit: "original",
    replaceReview,
  });

describe("transferLocale", () => {
  it("writes text, then images in order, and commits", async () => {
    expect(await run()).toEqual({ images: 2, needsManualReview: false });
    expect(calls).toEqual([
      "INSERT",
      "PUT e1/listings/tr-TR",
      "DELETE e1/listings/tr-TR/phoneScreenshots",
      "UPLOAD POST e1/listings/tr-TR/phoneScreenshots",
      "UPLOAD POST e1/listings/tr-TR/phoneScreenshots",
      "POST e1:commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW",
    ]);
  });

  it("opens no edit when an image cannot be downloaded", async () => {
    assetStatus = 404;
    await expect(run()).rejects.toThrow(/404/);
    expect(calls).toEqual([]);
  });

  it("refuses images outside Apple's CDN", async () => {
    await expect(
      run({ phoneUrls: ["https://evil.test/1.png"] })
    ).rejects.toThrow(/Only App Store Connect/);
  });

  it("starts over in a new edit when Google drops the first one", async () => {
    commitErrors = ["This Edit has expired, please create a new Edit."];
    expect((await run()).images).toBe(2);
    expect(calls.filter((call) => call === "INSERT")).toHaveLength(2);
    expect(calls.at(-1)).toContain("e2:commit");
  });

  it("does not cancel a running review on its own", async () => {
    commitErrors = ["You already have changes in review."];
    await expect(run()).rejects.toBeInstanceOf(ReviewInProgressError);
  });

  it("falls back to manual review when Play asks for it", async () => {
    commitErrors = [
      "Changes cannot be sent for review automatically. Please set the query parameter changesNotSentForReview to true.",
    ];
    expect((await run()).needsManualReview).toBe(true);
    expect(calls.at(-1)).toContain("changesNotSentForReview=true");
  });
});
