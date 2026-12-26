import { downloadAppleAsset } from "@/lib/apple/asset-download";
import { toPlayImage, type PlayImage } from "@/lib/image/play-image";
import { commitEdit, deleteEdit, insertEdit } from "./listings";
import { GooglePlayPublisherError, publisherFetch } from "./publisher";
import type { PhoneFit, TransferItem } from "./transfer";
import type { GooglePlayCredentials } from "./types";

const UPLOAD_BASE =
  "https://androidpublisher.googleapis.com/upload/androidpublisher/v3";
const RETRY_DELAYS_MS = [2_000, 8_000];

/** Fresh edits to try when Google drops one halfway. */
const EDIT_ATTEMPTS = 3;
const CONVERT_CONCURRENCY = 4;

/** Google is reviewing earlier changes; replacing them is the user's call. */
export class ReviewInProgressError extends Error {}

/** The edit expired, or the app was changed elsewhere in the meantime. */
function isEditLost(error: unknown): boolean {
  return (
    error instanceof GooglePlayPublisherError &&
    /create a new edit|edit has (expired|been deleted)/i.test(error.message)
  );
}

/** Retries only rejections that guarantee nothing was stored. */
export async function withRetry<T>(run: () => Promise<T>): Promise<T> {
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

/** Play appends the image to the end of its list. */
export async function uploadImage(
  credentials: GooglePlayCredentials,
  path: string,
  image: Pick<PlayImage, "data" | "contentType">
): Promise<void> {
  await withRetry(() =>
    publisherFetch(credentials, `${UPLOAD_BASE}${path}`, {
      method: "POST",
      searchParams: { uploadType: "media" },
      media: { data: image.data, contentType: image.contentType },
    })
  );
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
    await uploadImage(credentials, path, image);
  }
}

export type TransferPayload = Pick<
  TransferItem,
  "language" | "listing" | "phoneUrls" | "tabletUrls" | "iconUrl"
>;

type ImageGroup = [imageType: string, images: PlayImage[]];

async function prepareImages(
  payload: TransferPayload,
  phoneFit: PhoneFit
): Promise<ImageGroup[]> {
  const jobs = [
    ...payload.phoneUrls.map((url) => ({ url, kind: "phone" as const })),
    ...payload.tabletUrls.map((url) => ({ url, kind: "tablet" as const })),
    ...(payload.iconUrl
      ? [{ url: payload.iconUrl, kind: "icon" as const }]
      : []),
  ];
  const images: PlayImage[] = new Array(jobs.length);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const index = next++;
      const { url, kind } = jobs[index];
      const asset = await downloadAppleAsset(url);
      images[index] = await toPlayImage(asset.data, kind, phoneFit);
    }
  };
  await Promise.all(Array.from({ length: CONVERT_CONCURRENCY }, worker));

  const ofKind = (kind: "phone" | "tablet" | "icon") =>
    images.filter((_, index) => jobs[index].kind === kind);
  const tablet = ofKind("tablet");
  const groups: ImageGroup[] = [
    ["phoneScreenshots", ofKind("phone")],
    ["sevenInchScreenshots", tablet],
    ["tenInchScreenshots", tablet],
    ["icon", ofKind("icon")],
  ];
  return groups.filter(([, list]) => list.length > 0);
}

/**
 * Some apps may not send changes for review through the API; Play then says
 * so, and the changes are left in Play Console for the user to send.
 */
async function commit(
  credentials: GooglePlayCredentials,
  packageName: string,
  editId: string,
  replaceReview: boolean
): Promise<{ needsManualReview: boolean }> {
  const params = {
    changesInReviewBehavior: replaceReview
      ? "CANCEL_IN_REVIEW_AND_SUBMIT"
      : "ERROR_IF_IN_REVIEW",
  };
  try {
    await withRetry(() => commitEdit(credentials, packageName, editId, params));
    return { needsManualReview: false };
  } catch (error) {
    if (!(error instanceof GooglePlayPublisherError)) throw error;
    if (!replaceReview && /changes in review/i.test(error.message)) {
      throw new ReviewInProgressError(error.message);
    }
    if (
      !/set the query parameter changesNotSentForReview to true/i.test(
        error.message
      )
    ) {
      throw error;
    }
    await withRetry(() =>
      commitEdit(credentials, packageName, editId, {
        ...params,
        changesNotSentForReview: "true",
      })
    );
    return { needsManualReview: true };
  }
}

/**
 * Runs `write` in an edit of its own and commits it. Google drops edits after
 * a while, and whenever the app is changed elsewhere; then it starts over.
 */
export async function saveInEdit(
  credentials: GooglePlayCredentials,
  packageName: string,
  replaceReview: boolean,
  write: (editPath: string) => Promise<void>
): Promise<{ needsManualReview: boolean }> {
  for (let attempt = 1; ; attempt++) {
    const editId = await withRetry(() => insertEdit(credentials, packageName));
    try {
      await write(`/applications/${packageName}/edits/${editId}`);
      return await commit(credentials, packageName, editId, replaceReview);
    } catch (error) {
      if (isEditLost(error) && attempt < EDIT_ATTEMPTS) continue;
      // Uncommitted edits have no effect; removing them is only tidy.
      await deleteEdit(credentials, packageName, editId).catch(() => undefined);
      throw error;
    }
  }
}

/**
 * Transfers one language. The edit is opened only once every image is ready
 * and is committed right after the last upload.
 */
export async function transferLocale(
  credentials: GooglePlayCredentials,
  packageName: string,
  payload: TransferPayload,
  options: { phoneFit: PhoneFit; replaceReview: boolean }
): Promise<{ images: number; needsManualReview: boolean }> {
  const groups = await prepareImages(payload, options.phoneFit);

  const result = await saveInEdit(
    credentials,
    packageName,
    options.replaceReview,
    async (editPath) => {
      const listingPath = `${editPath}/listings/${encodeURIComponent(payload.language)}`;
      // The listing has to exist before Play accepts images for its language.
      if (payload.listing) {
        const body = payload.listing;
        await withRetry(() =>
          publisherFetch(credentials, listingPath, { method: "PUT", body })
        );
      }
      for (const [imageType, images] of groups) {
        await replaceImages(credentials, listingPath, imageType, images);
      }
    }
  );
  return {
    ...result,
    images: groups.reduce((total, [, list]) => total + list.length, 0),
  };
}
