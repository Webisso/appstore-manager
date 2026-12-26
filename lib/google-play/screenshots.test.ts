import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchPlayScreenshots, replacePlayScreenshot } from "./screenshots";

vi.mock("./auth", async (original) => ({
  ...(await original<typeof import("./auth")>()),
  getGoogleAccessToken: async () => "token",
}));

const CREDENTIALS = {
  serviceAccountJson: JSON.stringify({ client_email: "a@b", private_key: "k" }),
};
const calls: string[] = [];
const uploads: Buffer[] = [];
let originals: Record<string, Buffer>;
let overlay: Buffer;

const fill = (background: string) =>
  sharp({ create: { width: 90, height: 160, channels: 4, background } })
    .png()
    .toBuffer();

beforeEach(async () => {
  calls.length = 0;
  uploads.length = 0;
  originals = {
    a: await fill("#111111"),
    b: await fill("#222222"),
    c: await fill("#333333"),
  };
  overlay = await fill("#ff0000");

  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    if (url.hostname.endsWith("googleusercontent.com")) {
      return new Response(new Uint8Array(originals[url.pathname[1]]), {
        headers: { "Content-Type": "image/png" },
      });
    }
    const path = url.pathname.split("/edits/")[1];
    if (!path) return Response.json({ id: "e1" });
    if (init?.method === "GET") {
      return Response.json({
        images: ["a", "b", "c"].map((id) => ({
          id,
          sha256: `sha-${id}`,
          url: `https://lh3.googleusercontent.com/${id}`,
        })),
      });
    }
    if (url.pathname.startsWith("/upload/")) {
      uploads.push(Buffer.from(init?.body as Uint8Array));
      calls.push("UPLOAD");
    } else {
      calls.push(`${init?.method} ${path}`);
    }
    return Response.json({});
  });
});
afterEach(() => vi.unstubAllGlobals());

const run = (key: string) =>
  replacePlayScreenshot(
    CREDENTIALS,
    "com.x",
    { language: "tr-TR", imageType: "phoneScreenshots", index: 1, key, overlay },
    false
  );

describe("replacePlayScreenshot", () => {
  it("keeps the order by re-uploading the images behind it untouched", async () => {
    await run("sha-b");
    const path = "e1/listings/tr-TR/phoneScreenshots";
    expect(calls).toEqual([
      `DELETE ${path}/b`,
      `DELETE ${path}/c`,
      "UPLOAD",
      "UPLOAD",
      "POST e1:commit",
    ]);
    const painted = await sharp(uploads[0]).raw().toBuffer();
    expect([...painted.subarray(0, 3)]).toEqual([255, 0, 0]);
    expect(uploads[1].equals(originals.c)).toBe(true);
  });

  it("commits nothing when the image is no longer the previewed one", async () => {
    await expect(run("sha-old")).rejects.toThrow(/changed on the store/);
    expect(calls).toEqual(["DELETE e1"]);
  });
});

describe("fetchPlayScreenshots", () => {
  it("asks for the original size", async () => {
    const result = await fetchPlayScreenshots(CREDENTIALS, "com.x", ["tr-TR"], [
      "phoneScreenshots",
    ]);
    expect(result["tr-TR"].phoneScreenshots?.[0].url).toBe(
      "https://lh3.googleusercontent.com/a=s0"
    );
  });
});
