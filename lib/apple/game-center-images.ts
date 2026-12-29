import sharp from "sharp";
import { appleFetch } from "./client";
import {
  fetchAchievementLocalizations,
  retryWhenRateLimited,
} from "./game-center";
import { uploadChunks, type UploadOperation } from "./screenshot-upload";
import type {
  AppleCredentials,
  GameCenterAchievementLocalization,
  JsonApiResponse,
} from "./types";

const ACHIEVEMENT_IMAGE_SIZE = 1024;
const IMAGE_CONCURRENCY = 4;
/** Stop starting uploads after this, so the request ends before proxies cut it off. */
const TIME_BUDGET_MS = 30_000;

export interface AchievementImagesResult {
  uploaded: string[];
  /** Localizations still without an image; call again to continue. */
  remaining: number;
  errors: string[];
}

/** Game Center wants an opaque 1024x1024 image; files that already fit are kept as is. */
async function toAchievementImage(
  input: Buffer
): Promise<{ buffer: Buffer; mimeType: string; extension: string }> {
  const { width, height, format, hasAlpha } = await sharp(input).metadata();
  if (
    width === ACHIEVEMENT_IMAGE_SIZE &&
    height === ACHIEVEMENT_IMAGE_SIZE &&
    !hasAlpha &&
    (format === "png" || format === "jpeg")
  ) {
    return {
      buffer: input,
      mimeType: `image/${format}`,
      extension: format === "png" ? "png" : "jpg",
    };
  }

  const buffer = await sharp(input)
    .resize(ACHIEVEMENT_IMAGE_SIZE, ACHIEVEMENT_IMAGE_SIZE, { fit: "cover" })
    .flatten({ background: "#ffffff" })
    .png()
    .toBuffer();
  return { buffer, mimeType: "image/png", extension: "png" };
}

async function uploadImage(
  credentials: AppleCredentials,
  localization: GameCenterAchievementLocalization,
  fileName: string,
  image: { buffer: Buffer; mimeType: string }
): Promise<void> {
  // A localization holds one image, so an unfinished upload has to go first.
  if (localization.imageId) {
    await retryWhenRateLimited(() =>
      appleFetch(
        credentials,
        `/gameCenterAchievementImages/${localization.imageId}`,
        { method: "DELETE" }
      )
    );
  }

  const reservation = await retryWhenRateLimited(() =>
    appleFetch<JsonApiResponse<{ uploadOperations?: UploadOperation[] }>>(
      credentials,
      "/gameCenterAchievementImages",
      {
        method: "POST",
        body: {
          data: {
            type: "gameCenterAchievementImages",
            attributes: { fileName, fileSize: image.buffer.length },
            relationships: {
              gameCenterAchievementLocalization: {
                data: {
                  type: "gameCenterAchievementLocalizations",
                  id: localization.id,
                },
              },
            },
          },
        },
      }
    )
  );
  const reserved = Array.isArray(reservation.data)
    ? reservation.data[0]
    : reservation.data;
  const operations = reserved?.attributes?.uploadOperations ?? [];
  if (!reserved?.id || operations.length === 0) {
    throw new Error("Apple did not return upload operations.");
  }

  await uploadChunks(image.buffer, operations, image.mimeType);

  await retryWhenRateLimited(() =>
    appleFetch(credentials, `/gameCenterAchievementImages/${reserved.id}`, {
      method: "PATCH",
      body: {
        data: {
          type: "gameCenterAchievementImages",
          id: reserved.id,
          attributes: { uploaded: true },
        },
      },
    })
  );
}

/** Adds one icon to every localization of an achievement that has no image. */
export async function uploadMissingAchievementImages(
  credentials: AppleCredentials,
  achievementId: string,
  fileName: string,
  input: Buffer
): Promise<AchievementImagesResult> {
  const deadline = Date.now() + TIME_BUDGET_MS;
  const localizations = await retryWhenRateLimited(() =>
    fetchAchievementLocalizations(credentials, achievementId)
  );
  const queue = localizations.filter((loc) => !loc.hasImage);
  const result: AchievementImagesResult = {
    uploaded: [],
    remaining: 0,
    errors: [],
  };
  if (queue.length === 0) return result;

  const image = await toAchievementImage(input);
  const name = `${fileName.replace(/\.[^.]+$/, "")}.${image.extension}`;

  await Promise.all(
    Array.from({ length: IMAGE_CONCURRENCY }, async () => {
      while (Date.now() < deadline) {
        const loc = queue.shift();
        if (!loc) return;
        try {
          await uploadImage(credentials, loc, name, image);
          result.uploaded.push(loc.locale);
        } catch (error) {
          result.errors.push(
            `${loc.locale}: ${error instanceof Error ? error.message : "Failed."}`
          );
        }
      }
    })
  );

  result.remaining = queue.length;
  return result;
}
