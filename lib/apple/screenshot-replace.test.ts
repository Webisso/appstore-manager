import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { replaceScreenshot } from "./screenshot-replace";

vi.mock("./auth", () => ({ generateAppleJwt: async () => "token" }));

const CREDENTIALS = { issuerId: "i", keyId: "k", privateKey: "p" };

interface Shot {
  id: string;
  fileName: string;
  state: string;
}

let shots: Shot[] = [];
let uploads: Buffer[] = [];
/** Delivery state of each upload in turn; COMPLETE once used up. */
let states: string[] = [];
const calls: string[] = [];
let png: Buffer;
let overlay: Buffer;

const fill = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 4, background } }).png().toBuffer();

beforeEach(async () => {
  png = await fill(100, 200, "#ffffff");
  // Left half red, right half transparent, at half the screenshot's size.
  overlay = await sharp(await fill(50, 100, "#00000000"))
    .composite([{ input: await fill(25, 100, "#ff0000"), left: 0, top: 0 }])
    .png()
    .toBuffer();
  uploads = [];
  states = [];
  calls.length = 0;

  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const method = init?.method ?? "GET";
    if (url.hostname.endsWith("mzstatic.com")) {
      return new Response(new Uint8Array(png), {
        headers: { "Content-Type": "image/png" },
      });
    }
    if (url.hostname === "upload.test") {
      uploads.push(Buffer.from(init?.body as Uint8Array));
      return new Response(null);
    }
    const path = url.pathname.replace("/v1/", "");
    const id = path.split("/")[1];
    if (method === "GET" && path.startsWith("appScreenshotSets")) {
      return Response.json({
        data: shots.map((shot) => ({
          id: shot.id,
          attributes: {
            fileName: shot.fileName,
            imageAsset: {
              templateUrl: "https://a.mzstatic.com/{w}x{h}.{f}",
              width: 100,
              height: 200,
            },
          },
        })),
      });
    }
    if (method === "GET") {
      const state = shots.find((shot) => shot.id === id)?.state;
      return Response.json({
        data: { id, attributes: { assetDeliveryState: { state } } },
      });
    }
    const body = init?.body ? JSON.parse(init.body as string) : undefined;
    if (method === "POST") {
      const { fileName, fileSize } = body.data.attributes;
      const shot = {
        id: `new${uploads.length + 1}`,
        fileName,
        state: states.shift() ?? "COMPLETE",
      };
      shots.push(shot);
      calls.push(`UPLOAD ${shot.id}`);
      return Response.json({
        data: {
          id: shot.id,
          attributes: {
            uploadOperations: [
              { url: "https://upload.test/", offset: 0, length: fileSize },
            ],
          },
        },
      });
    }
    if (method === "DELETE") {
      calls.push(`DELETE ${id}`);
      shots = shots.filter((shot) => shot.id !== id);
    } else if (path.includes("relationships")) {
      const order = body.data.map((item: { id: string }) => item.id);
      shots = order.map((key: string) => shots.find((s) => s.id === key)!);
    }
    return new Response(null, { status: 204 });
  });
});
afterEach(() => vi.unstubAllGlobals());

function givenShots(count: number) {
  shots = Array.from({ length: count }, (_, i) => ({
    id: `s${i + 1}`,
    fileName: `${i + 1}.png`,
    state: "COMPLETE",
  }));
}
const run = (screenshotId = "s2") =>
  replaceScreenshot(CREDENTIALS, { setId: "set", screenshotId, overlay });
const order = () => shots.map((shot) => shot.id);

describe("replaceScreenshot", () => {
  it("puts the new image in place before deleting the old one", async () => {
    givenShots(3);
    await run();
    expect(calls).toEqual(["UPLOAD new1", "DELETE s2"]);
    expect(order()).toEqual(["s1", "new1", "s3"]);
  });

  it("uploads the painted image at full size without alpha", async () => {
    givenShots(1);
    await run("s1");
    const { data, info } = await sharp(uploads[0])
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: 100, height: 200, channels: 3 });
    const at = (x: number) => [...data.subarray((100 * 100 + x) * 3).subarray(0, 3)];
    expect(at(10)).toEqual([255, 0, 0]);
    expect(at(90)).toEqual([255, 255, 255]);
  });

  it("makes room first when the set is full", async () => {
    givenShots(10);
    await run();
    expect(calls).toEqual(["DELETE s2", "UPLOAD new1"]);
    expect(order()[1]).toBe("new1");
    expect(shots).toHaveLength(10);
  });

  it("keeps the old image when Apple rejects the new one", async () => {
    givenShots(3);
    states = ["FAILED"];
    await expect(run()).rejects.toThrow(/rejected/);
    expect(order()).toEqual(["s1", "s2", "s3"]);
  });

  it("puts the original back when a full set rejects the new one", async () => {
    givenShots(10);
    states = ["FAILED"];
    await expect(run()).rejects.toThrow(/rejected/);
    expect(order()[1]).toBe("new2");
    expect(shots).toHaveLength(10);
    expect(uploads[1].equals(png)).toBe(true);
  });

  it("touches nothing when the screenshot is gone", async () => {
    givenShots(3);
    await expect(run("other")).rejects.toThrow(/changed on the store/);
    expect(calls).toEqual([]);
  });
});
