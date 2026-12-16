import { downloadAppleAsset } from "@/lib/apple/asset-download";
import { toPlayImage, type PlayImage } from "@/lib/image/play-image";
import { commitEdit } from "./listings";
import { GooglePlayPublisherError, publisherFetch } from "./publisher";
import type { PhoneFit, TransferItem } from "./transfer";
import type { GooglePlayCredentials } from "./types";

const UPLOAD_BASE =
  "https://androidpublisher.googleapis.com/upload/androidpublisher/v3";
const RETRY_DELAYS_MS = [2_000, 8_000];

/**
 * `touched` tells the caller whether the edit already holds part of this
 * locale. Publishing it then would leave a half-filled listing.
 */
export class StageError extends Error {
  touched: boolean;

  constructor(message: string, touched: boolean) {
    super(message);
    this.name = "StageError";
    this.touched = touched;
  }
}

/** Retries only rejections that guarantee nothing was stored. */
async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      return await run();
    } catch (error) {
      const retryable =
        error instanceof GooglePlayPublisherError &&
        (error.status === 429 || error.status === 503);
      if (!retryable) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return run();
}

async function replaceImages(
  credentials: GooglePlayCredentials,
  listingPath: string,
  imageType: string,
  images: PlayImage[]
): Promise<void> {
  const path = `${listingPath}/${imageType}`;
  await withRetry(() => publisherFetch(credentials, path, { method: "DELETE" }));
  // One at a time: Play shows screenshots in upload order.
  for (const image of images) {
    await withRetry(() =>
      publisherFetch(credentials, `${UPLOAD_BASE}${path}`, {
        method: "POST",
        searchParams: { uploadType: "media" },
        media: { data: image.data, contentType: image.contentType },
      })
    );
  }
}

export type StagePayload = Pick<
  TransferItem,
  "language" | "listing" | "phoneUrls" | "tabletUrls" | "iconUrl"
>;

/** Writes one locale into an open edit. Nothing is public until the commit. */
export async function stageLocale(
  credentials: GooglePlayCredentials,
  packageName: string,
  editId: string,
  payload: StagePayload,
  phoneFit: PhoneFit
): Promise<{ images: number }> {
  let touched = false;

  try {
    // Download and convert everything before the edit is changed.
    const convert = async (
      urls: string[],
      kind: "phone" | "tablet" | "icon"
    ) => {
      const images: PlayImage[] = [];
      for (const url of urls) {
        const asset = await downloadAppleAsset(url);
        images.push(await toPlayImage(asset.data, kind, phoneFit));
      }
      return images;
    };
    const phone = await convert(payload.phoneUrls, "phone");
    const tablet = await convert(payload.tabletUrls, "tablet");
    const icon = await convert(payload.iconUrl ? [payload.iconUrl] : [], "icon");

    const listingPath = `/applications/${packageName}/edits/${editId}/listings/${encodeURIComponent(payload.language)}`;
    touched = true;

    // The listing has to exist before Play accepts images for its language.
    if (payload.listing) {
      const body = payload.listing;
      await withRetry(() =>
        publisherFetch(credentials, listingPath, { method: "PUT", body })
      );
    }

    const groups: Array<[string, PlayImage[]]> = [
      ["phoneScreenshots", phone],
      ["sevenInchScreenshots", tablet],
      ["tenInchScreenshots", tablet],
      ["icon", icon],
    ];
    let uploaded = 0;
    for (const [imageType, images] of groups) {
      if (images.length === 0) continue;
      await replaceImages(credentials, listingPath, imageType, images);
      uploaded += images.length;
    }
    return { images: uploaded };
  } catch (error) {
    throw new StageError(
      error instanceof Error ? error.message : "Transfer failed.",
      touched
    );
  }
}

/**
 * Commits without cancelling a review that is already running. Some apps may
 * not send changes for review through the API; Play then says so, and the
 * changes are left in Play Console for the user to send.
 */
export async function publishTransfer(
  credentials: GooglePlayCredentials,
  packageName: string,
  editId: string
): Promise<{ needsManualReview: boolean }> {
  const params = { changesInReviewBehavior: "ERROR_IF_IN_REVIEW" };
  try {
    await commitEdit(credentials, packageName, editId, params);
    return { needsManualReview: false };
  } catch (error) {
    const manualOnly =
      error instanceof GooglePlayPublisherError &&
      /set the query parameter changesNotSentForReview to true/i.test(
        error.message
      );
    if (!manualOnly) throw error;
    await commitEdit(credentials, packageName, editId, {
      ...params,
      changesNotSentForReview: "true",
    });
    return { needsManualReview: true };
  }
}
