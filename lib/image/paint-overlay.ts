import sharp from "sharp";

/** Google Play's limit; App Store Connect accepts larger files. */
const MAX_PNG_BYTES = 8 * 1024 * 1024;

/**
 * Lays a transparent paint layer over a screenshot. The layer is stretched to
 * the screenshot, so a stroke lands on the same relative spot in every locale.
 * Pixel size stays the same and alpha is dropped: both stores refuse it.
 */
export async function applyPaintOverlay(
  image: Buffer,
  overlay: Buffer
): Promise<{ data: Buffer; contentType: string }> {
  const base = await sharp(image)
    .rotate()
    .flatten({ background: "#ffffff" })
    .toColourspace("srgb")
    .png()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = base.info;

  const layer = await sharp(overlay)
    .resize(width, height, { fit: "fill" })
    .png()
    .toBuffer();
  const painted = await sharp(base.data)
    .composite([{ input: layer }])
    .removeAlpha()
    .png()
    .toBuffer();

  if (painted.length <= MAX_PNG_BYTES) {
    return { data: painted, contentType: "image/png" };
  }
  const jpeg = await sharp(painted)
    .jpeg({ quality: 95, chromaSubsampling: "4:4:4" })
    .toBuffer();
  return { data: jpeg, contentType: "image/jpeg" };
}
