import sharp from "sharp";
import type { PhoneFit, PlayImageKind } from "@/lib/google-play/transfer";

/**
 * Google Play limits, from Play Console Help "Add preview assets":
 * sides of 320–3840 px, long side at most 2.3× the short side, 8 MB, no alpha.
 * Tablets additionally need 9:16 / 16:9 and at least 1080 px.
 */
const MIN_SIDE = 320;
const MAX_SIDE = 3840;
const MAX_RATIO = 2.3;
const MAX_BYTES = 8 * 1024 * 1024;
const ICON_SIZE = 512;

/** 9:16 canvases are 9k × 16k, so the ratio is always exact. */
const MIN_K = 120; // 1080 × 1920
const MAX_K = MAX_SIDE / 16; // 2160 × 3840

/** Largest step between neighbouring edge pixels that still extends cleanly. */
const SMOOTH_EDGE_STEP = 24;
/** Share of an edge in one colour that makes that colour the background. */
const BACKGROUND_SHARE = 0.6;

export interface PlayImage {
  data: Buffer;
  contentType: string;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Final canvas for a screenshot. The artwork itself is never cropped. */
export function getPlayCanvas(
  { width, height }: Size,
  kind: "phone" | "tablet",
  phoneFit: PhoneFit
): Size {
  const short = Math.min(width, height);
  const long = Math.max(width, height);

  if (kind === "phone" && phoneFit === "original" && long / short <= MAX_RATIO) {
    const scale =
      long > MAX_SIDE ? MAX_SIDE / long : short < MIN_SIDE ? MIN_SIDE / short : 1;
    return {
      width: Math.round(width * scale),
      height: Math.round(height * scale),
    };
  }

  const k = Math.min(
    MAX_K,
    Math.max(MIN_K, Math.ceil(Math.max(short / 9, long / 16)))
  );
  return height >= width
    ? { width: 9 * k, height: 16 * k }
    : { width: 16 * k, height: 9 * k };
}

type Rgb = { r: number; g: number; b: number };

/**
 * How to continue the artwork past one edge: repeat its pixels when they are
 * plain or a gradient, fill with the background colour when only a few details
 * touch the edge, or give up (`null`) when the edge is busy.
 */
async function getEdgeFill(
  image: Buffer,
  region: { left: number; top: number; width: number; height: number }
): Promise<"copy" | Rgb | null> {
  const { data, info } = await sharp(image)
    .extract(region)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { channels } = info;

  let smooth = true;
  for (let i = channels; i < data.length && smooth; i++) {
    smooth = Math.abs(data[i] - data[i - channels]) <= SMOOTH_EDGE_STEP;
  }
  if (smooth) return "copy";

  const counts = new Map<number, number>();
  for (let i = 0; i < data.length; i += channels) {
    const color = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    counts.set(color, (counts.get(color) ?? 0) + 1);
  }
  const [color, count] = [...counts].reduce((a, b) => (b[1] > a[1] ? b : a));
  if (count < (data.length / channels) * BACKGROUND_SHARE) return null;
  return { r: color >> 16, g: (color >> 8) & 255, b: color & 255 };
}

/**
 * Centres the artwork on the canvas. Where its background cannot be continued,
 * a blurred copy goes behind it instead of streaks of stretched pixels.
 */
async function padToCanvas(artwork: Buffer, size: Size, canvas: Size) {
  const { width, height } = size;
  const left = Math.floor((canvas.width - width) / 2);
  const top = Math.floor((canvas.height - height) / 2);
  const sides = [
    { pad: { top }, edge: { left: 0, top: 0, width, height: 1 } },
    {
      pad: { bottom: canvas.height - height - top },
      edge: { left: 0, top: height - 1, width, height: 1 },
    },
    { pad: { left }, edge: { left: 0, top: 0, width: 1, height } },
    {
      pad: { right: canvas.width - width - left },
      edge: { left: width - 1, top: 0, width: 1, height },
    },
  ].filter(({ pad }) => Object.values(pad)[0] > 0);

  const fills = await Promise.all(
    sides.map(({ edge }) => getEdgeFill(artwork, edge))
  );

  if (fills.includes(null)) {
    const backdrop = await sharp(artwork)
      .resize(canvas.width, canvas.height, { fit: "cover" })
      .blur(60)
      .png()
      .toBuffer();
    return sharp(backdrop).composite([{ input: artwork, left, top }]);
  }

  let padded = artwork;
  for (const [index, { pad }] of sides.entries()) {
    const fill = fills[index]!;
    padded = await sharp(padded)
      .extend(
        fill === "copy"
          ? { ...pad, extendWith: "copy" }
          : { ...pad, background: fill }
      )
      .png()
      .toBuffer();
  }
  return sharp(padded);
}

export async function toPlayScreenshot(
  input: Buffer,
  kind: "phone" | "tablet",
  phoneFit: PhoneFit
): Promise<PlayImage> {
  const upright = await sharp(input)
    .rotate()
    .flatten({ background: "#ffffff" })
    .toColourspace("srgb")
    .png()
    .toBuffer({ resolveWithObject: true });

  const canvas = getPlayCanvas(upright.info, kind, phoneFit);
  const artwork = await sharp(upright.data)
    .resize(canvas.width, canvas.height, { fit: "inside" })
    .png()
    .toBuffer({ resolveWithObject: true });

  const padded = await padToCanvas(artwork.data, artwork.info, canvas);
  const pixels = await padded.removeAlpha().png().toBuffer();

  const jpeg = await sharp(pixels)
    .jpeg({ quality: 92, chromaSubsampling: "4:4:4" })
    .toBuffer();

  // Flat artwork is smaller as PNG, photographic artwork by far as JPEG.
  return pixels.length <= Math.min(jpeg.length, MAX_BYTES)
    ? { data: pixels, contentType: "image/png", ...canvas }
    : { data: jpeg, contentType: "image/jpeg", ...canvas };
}

export async function toPlayIcon(input: Buffer): Promise<PlayImage> {
  const data = await sharp(input)
    .resize(ICON_SIZE, ICON_SIZE, { fit: "cover" })
    .ensureAlpha()
    .png({ compressionLevel: 9 })
    .toBuffer();
  return { data, contentType: "image/png", width: ICON_SIZE, height: ICON_SIZE };
}

export function toPlayImage(
  input: Buffer,
  kind: PlayImageKind,
  phoneFit: PhoneFit
): Promise<PlayImage> {
  return kind === "icon"
    ? toPlayIcon(input)
    : toPlayScreenshot(input, kind, phoneFit);
}
