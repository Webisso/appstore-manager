import type { FastEditTarget } from "@/lib/screenshots/fast-edit";
import {
  generateScreenshotWithProvider,
  getImageProviderOptions,
  type ImageProviderConfig,
} from "@/lib/screenshots/image-provider";

/** What is laid over a store screenshot: the paint, or a whole AI image. */
export interface ScreenshotLayer {
  /** Object URL for the preview; whoever drops the layer revokes it. */
  url: string;
  base64: string;
}

export async function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

export async function toLayer(blob: Blob): Promise<ScreenshotLayer> {
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(",")[1]);
    reader.onerror = () => reject(new Error("Could not read the image."));
    reader.readAsDataURL(blob);
  });
  return { url: URL.createObjectURL(blob), base64 };
}

/** `null` until Wiro is verified and has an image model in Settings. */
export function getWiroProvider(): ImageProviderConfig | null {
  return (
    getImageProviderOptions().find((option) => option.id === "wiro")?.config ??
    null
  );
}

/**
 * Edits one language's own screenshot with the prompt. Models rarely return
 * the exact size, so the result is scaled to cover the screenshot and cropped
 * around the centre here: the preview then shows precisely what is saved.
 */
export async function generateAiLayer(
  provider: ImageProviderConfig,
  target: FastEditTarget,
  request: {
    prompt: string;
    setId: string;
    setLabel: string;
    index: number;
    totalInSet: number;
  }
): Promise<ScreenshotLayer> {
  const original = await loadImage(target.image.url);
  const width = original.naturalWidth;
  const height = original.naturalHeight;

  const result = await generateScreenshotWithProvider(provider, {
    sourceImageUrl: target.image.url,
    // Same source and target language: an edit, not a translation.
    sourceLocale: target.locale,
    targetLocale: target.locale,
    displayType: request.setId,
    displayLabel: request.setLabel,
    screenshotIndex: request.index + 1,
    totalInSet: request.totalInSet,
    sourceWidth: width,
    sourceHeight: height,
    customInstructions: request.prompt,
  });

  const generated = await loadImage(
    `data:${result.mimeType};base64,${result.imageBase64}`
  );
  const scale = Math.max(
    width / generated.naturalWidth,
    height / generated.naturalHeight
  );
  const drawnWidth = generated.naturalWidth * scale;
  const drawnHeight = generated.naturalHeight * scale;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  // Stores refuse transparency; keep the old image from shining through.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(
    generated,
    (width - drawnWidth) / 2,
    (height - drawnHeight) / 2,
    drawnWidth,
    drawnHeight
  );
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png")
  );
  if (!blob) throw new Error("Could not prepare the generated image.");
  return toLayer(blob);
}
