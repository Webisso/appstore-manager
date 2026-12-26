import sharp from "sharp";
import { downloadImage } from "@/lib/image/download-image";
import { applyPaintOverlay } from "@/lib/image/paint-overlay";
import { withReadEdit } from "./listings";
import { GooglePlayPublisherError, publisherFetch } from "./publisher";
import { saveInEdit, uploadImage, withRetry } from "./transfer-edit";
import type {
  GooglePlayCredentials,
  PlayScreenshot,
  PlayScreenshotType,
} from "./types";

const LIST_CONCURRENCY = 6;

interface ImagesResponse {
  images?: Array<{ id?: string; url?: string; sha256?: string }>;
}

async function listImages(
  credentials: GooglePlayCredentials,
  path: string
): Promise<PlayScreenshot[]> {
  const response = await withRetry(() =>
    publisherFetch<ImagesResponse | undefined>(credentials, path)
  );
  return (response?.images ?? []).flatMap(({ id, url, sha256 }) =>
    id && url
      ? [
          {
            id,
            key: sha256 ?? id,
            // Google serves a small preview unless the original size is asked for.
            url: `${url.replace(/=[^/=]*$/, "")}=s0`,
          },
        ]
      : []
  );
}

export function downloadPlayAsset(url: string | undefined) {
  return downloadImage(url, {
    hostSuffix: ".googleusercontent.com",
    company: "Google",
    store: "Google Play",
  });
}

export async function fetchPlayScreenshots(
  credentials: GooglePlayCredentials,
  packageName: string,
  languages: string[],
  imageTypes: PlayScreenshotType[]
): Promise<Record<string, Partial<Record<PlayScreenshotType, PlayScreenshot[]>>>> {
  const result: Awaited<ReturnType<typeof fetchPlayScreenshots>> =
    Object.fromEntries(languages.map((language) => [language, {}]));

  await withReadEdit(credentials, packageName, async (editId) => {
    const queue = languages.flatMap((language) =>
      imageTypes.map((type) => ({ language, type }))
    );
    const worker = async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const { language, type } = job;
        result[language][type] = await listImages(
          credentials,
          `/applications/${packageName}/edits/${editId}/listings/${encodeURIComponent(language)}/${type}`
        );
      }
    };
    await Promise.all(Array.from({ length: LIST_CONCURRENCY }, worker));
  });
  return result;
}

/** Play takes PNG and JPEG; anything else its CDN returns is converted. */
async function toUploadable(asset: { data: Buffer; contentType: string }) {
  if (/^image\/(png|jpeg)\b/.test(asset.contentType)) return asset;
  const data = await sharp(asset.data).removeAlpha().png().toBuffer();
  return { data, contentType: "image/png" };
}

/**
 * Paints over one screenshot. Play cannot insert or reorder images, so the
 * ones after it are removed too and uploaded again behind the new one. Nothing
 * is visible on Play until the edit is committed as a whole.
 */
export async function replacePlayScreenshot(
  credentials: GooglePlayCredentials,
  packageName: string,
  payload: {
    language: string;
    imageType: PlayScreenshotType;
    index: number;
    key: string;
    overlay: Buffer;
  },
  replaceReview: boolean
): Promise<{ needsManualReview: boolean }> {
  return saveInEdit(credentials, packageName, replaceReview, async (editPath) => {
    const path = `${editPath}/listings/${encodeURIComponent(payload.language)}/${payload.imageType}`;
    const images = await listImages(credentials, path);
    if (images[payload.index]?.key !== payload.key) {
      throw new GooglePlayPublisherError(
        "This screenshot changed on the store. Reopen Fast Edit and try again.",
        409
      );
    }

    const tail = images.slice(payload.index);
    const uploads = await Promise.all(
      tail.map(async (image, position) => {
        const asset = await downloadPlayAsset(image.url);
        return position === 0
          ? applyPaintOverlay(asset.data, payload.overlay)
          : toUploadable(asset);
      })
    );

    for (const image of tail) {
      await withRetry(() =>
        publisherFetch(credentials, `${path}/${encodeURIComponent(image.id)}`, {
          method: "DELETE",
        })
      );
    }
    for (const upload of uploads) await uploadImage(credentials, path, upload);
  });
}
