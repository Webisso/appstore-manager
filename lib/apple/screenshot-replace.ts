import { applyPaintOverlay } from "@/lib/image/paint-overlay";
import { downloadAppleAsset } from "./asset-download";
import { appleFetch } from "./client";
import { uploadScreenshotToSet } from "./screenshot-upload";
import { resolveImageAssetUrl } from "./screenshots";
import type {
  AppleCredentials,
  ImageAsset,
  JsonApiResource,
  JsonApiResponse,
} from "./types";

/** App Store Connect holds at most ten screenshots per device size. */
const MAX_SET_SIZE = 10;
const POLL_INTERVAL_MS = 2_000;
const PROCESSING_TIMEOUT_MS = 2 * 60_000;

/** The store no longer has the screenshot the user edited. */
export class ScreenshotChangedError extends Error {
  constructor() {
    super("This screenshot changed on the store. Reopen Fast Edit and try again.");
  }
}

interface ScreenshotAttributes {
  fileName?: string;
  imageAsset?: ImageAsset;
  assetDeliveryState?: {
    state?: string;
    errors?: Array<{ code?: string; description?: string }>;
  };
}

async function listSet(
  credentials: AppleCredentials,
  setId: string
): Promise<JsonApiResource<ScreenshotAttributes>[]> {
  const { data } = await appleFetch<JsonApiResponse<ScreenshotAttributes>>(
    credentials,
    `/appScreenshotSets/${encodeURIComponent(setId)}/appScreenshots`,
    {
      searchParams: {
        limit: 200,
        "fields[appScreenshots]": "fileName,imageAsset",
      },
    }
  );
  return Array.isArray(data) ? data : data ? [data] : [];
}

function deleteScreenshot(credentials: AppleCredentials, id: string) {
  return appleFetch<void>(
    credentials,
    `/appScreenshots/${encodeURIComponent(id)}`,
    { method: "DELETE" }
  );
}

function setOrder(credentials: AppleCredentials, setId: string, ids: string[]) {
  return appleFetch<void>(
    credentials,
    `/appScreenshotSets/${encodeURIComponent(setId)}/relationships/appScreenshots`,
    {
      method: "PATCH",
      body: { data: ids.map((id) => ({ type: "appScreenshots", id })) },
    }
  );
}

/** Apple checks the image after the upload; only then is it really there. */
async function waitUntilProcessed(credentials: AppleCredentials, id: string) {
  const deadline = Date.now() + PROCESSING_TIMEOUT_MS;
  for (;;) {
    const { data } = await appleFetch<JsonApiResponse<ScreenshotAttributes>>(
      credentials,
      `/appScreenshots/${encodeURIComponent(id)}`,
      { searchParams: { "fields[appScreenshots]": "assetDeliveryState" } }
    );
    const delivery = (Array.isArray(data) ? data[0] : data)?.attributes
      ?.assetDeliveryState;
    if (delivery?.state === "COMPLETE") return;
    if (delivery?.state === "FAILED") {
      const reason = delivery.errors
        ?.map((error) => error.description || error.code)
        .filter(Boolean)
        .join(" ");
      throw new Error(`Apple rejected the image. ${reason ?? ""}`.trim());
    }
    if (Date.now() >= deadline) {
      throw new Error("Apple took too long to process the image.");
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

function editedFileName(fileName: string | undefined): string {
  const base = (fileName ?? "screenshot")
    .replace(/\.[^.]+$/, "")
    .replace(/-edit-[a-z0-9]+$/, "");
  return `${base}-edit-${Date.now().toString(36)}`;
}

/**
 * Paints over one screenshot and puts the result in the same position. The
 * old image is deleted last, except in a full set: there it has to make room
 * first and is uploaded again when the new one fails.
 */
export async function replaceScreenshot(
  credentials: AppleCredentials,
  payload: { setId: string; screenshotId: string; overlay: Buffer }
): Promise<{ screenshotId: string }> {
  const { setId, screenshotId, overlay } = payload;
  const current = await listSet(credentials, setId);
  const old = current.find((shot) => shot.id === screenshotId);
  if (!old) throw new ScreenshotChangedError();

  const ids = current.map((shot) => shot.id);
  const asset = old.attributes?.imageAsset;
  const original = await downloadAppleAsset(asset && resolveImageAssetUrl(asset));
  const painted = await applyPaintOverlay(original.data, overlay);

  const upload = async (
    name: string,
    image: { data: Buffer; contentType: string }
  ) => {
    const ext = image.contentType === "image/jpeg" ? "jpg" : "png";
    const id = await uploadScreenshotToSet(
      credentials,
      setId,
      `${name}.${ext}`,
      image.data,
      image.contentType
    );
    await waitUntilProcessed(credentials, id);
    return id;
  };
  const withReplacement = (id: string) =>
    ids.map((existing) => (existing === screenshotId ? id : existing));

  const isFull = ids.length >= MAX_SET_SIZE;
  const name = editedFileName(old.attributes?.fileName);
  let newId: string;

  if (isFull) await deleteScreenshot(credentials, screenshotId);
  try {
    newId = await upload(name, painted);
    if (!isFull) {
      await setOrder(
        credentials,
        setId,
        ids.flatMap((id) => (id === screenshotId ? [newId, id] : [id]))
      );
    }
  } catch (error) {
    // A failed upload can leave a broken entry behind; it carries our name.
    const leftovers = await listSet(credentials, setId).catch(() => []);
    for (const shot of leftovers) {
      if (shot.attributes?.fileName?.startsWith(`${name}.`)) {
        await deleteScreenshot(credentials, shot.id).catch(() => undefined);
      }
    }
    if (isFull) {
      const reason = error instanceof Error ? error.message : "Upload failed.";
      try {
        const restoredId = await upload(`${name}-original`, original);
        await setOrder(credentials, setId, withReplacement(restoredId));
      } catch {
        throw new Error(
          `${reason} The original image could not be put back either; check this locale in App Store Connect.`
        );
      }
    }
    throw error;
  }

  if (isFull) await setOrder(credentials, setId, withReplacement(newId));
  else await deleteScreenshot(credentials, screenshotId);
  return { screenshotId: newId };
}
