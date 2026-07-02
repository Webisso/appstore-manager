import sharp from "sharp";
import {
  IPAD_UPLOAD_HEIGHT,
  IPAD_UPLOAD_WIDTH,
} from "@/lib/apple/screenshot-dimensions";
import type { ResizedScreenshot } from "@/lib/image/resize-iphone-screenshot";

export async function resizeIpadScreenshot(
  input: Buffer | Uint8Array
): Promise<ResizedScreenshot> {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);

  const output = await sharp(buffer)
    .resize(IPAD_UPLOAD_WIDTH, IPAD_UPLOAD_HEIGHT, {
      fit: "cover",
      position: "centre",
    })
    .png()
    .toBuffer();

  return {
    imageBase64: output.toString("base64"),
    mimeType: "image/png",
    width: IPAD_UPLOAD_WIDTH,
    height: IPAD_UPLOAD_HEIGHT,
  };
}

export async function resizeIpadScreenshotFromBase64(
  imageBase64: string
): Promise<ResizedScreenshot> {
  return resizeIpadScreenshot(Buffer.from(imageBase64, "base64"));
}
