import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { getPlayCanvas, toPlayIcon, toPlayScreenshot } from "./play-image";

const solid = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 4, background } }).png().toBuffer();

async function pixel(image: Buffer, left: number, top: number) {
  const data = await sharp(image)
    .extract({ left, top, width: 1, height: 1 })
    .raw()
    .toBuffer();
  return [...data];
}

describe("getPlayCanvas", () => {
  it("keeps 6.3 inch iPhone screenshots untouched", () => {
    const size = { width: 1206, height: 2622 };
    expect(getPlayCanvas(size, "phone", "original")).toEqual(size);
  });

  it.each([
    ["phone", 1206, 2622],
    ["phone", 750, 1334],
    ["tablet", 2064, 2752],
    ["tablet", 2752, 2064],
    ["tablet", 768, 1024],
  ] as const)("makes an exact 16:9 canvas for %s %ix%i", (kind, width, height) => {
    const canvas = getPlayCanvas({ width, height }, kind, "9:16");
    const long = Math.max(canvas.width, canvas.height);
    const short = Math.min(canvas.width, canvas.height);
    expect(long * 9).toBe(short * 16);
    expect(short).toBeGreaterThanOrEqual(1080);
    expect(long).toBeLessThanOrEqual(3840);
    expect(canvas.height > canvas.width).toBe(height > width);
  });

  it("pads phone images Play would reject for their ratio", () => {
    const canvas = getPlayCanvas({ width: 1000, height: 2400 }, "phone", "original");
    expect(canvas.height * 9).toBe(canvas.width * 16);
  });
});

describe("toPlayScreenshot", () => {
  it("continues a plain background and drops alpha", async () => {
    const image = await toPlayScreenshot(
      await solid(1032, 1376, "#3366cc"),
      "tablet",
      "original"
    );
    const meta = await sharp(image.data).metadata();
    expect([meta.width, meta.height]).toEqual([image.width, image.height]);
    expect(meta.hasAlpha).toBe(false);
    expect(await pixel(image.data, 5, 5)).toEqual([0x33, 0x66, 0xcc]);
  });

  it("fills with the background colour when a detail touches the edge", async () => {
    const detail = await solid(200, 1376, "#ff0000");
    const artwork = await sharp(await solid(1032, 1376, "#ffffff"))
      .composite([{ input: detail, left: 416, top: 0 }])
      .png()
      .toBuffer();
    const image = await toPlayScreenshot(artwork, "tablet", "original");
    expect(await pixel(image.data, Math.floor(image.width / 2), 5)).toEqual([
      255, 255, 255,
    ]);
  });

  it("uses a blurred backdrop when content reaches the edge", async () => {
    const width = 1032;
    const height = 1376;
    const raw = Buffer.alloc(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      raw.fill(Math.floor((i % width) / 20) % 2 ? 255 : 0, i * 3, i * 3 + 3);
    }
    const striped = await sharp(raw, { raw: { width, height, channels: 3 } })
      .png()
      .toBuffer();
    const image = await toPlayScreenshot(striped, "tablet", "original");
    const [value] = await pixel(image.data, Math.floor(image.width / 2), 5);
    expect(value).toBeGreaterThan(60);
    expect(value).toBeLessThan(195);
  });
});

describe("toPlayIcon", () => {
  it("produces a 512 px icon under 1 MB", async () => {
    const icon = await toPlayIcon(await solid(1024, 1024, "#ff0000"));
    const meta = await sharp(icon.data).metadata();
    expect([meta.width, meta.height, meta.hasAlpha]).toEqual([512, 512, true]);
    expect(icon.data.length).toBeLessThanOrEqual(1024 * 1024);
  });
});
