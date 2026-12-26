import { fetchWithTimeout } from "@/lib/async-timeout";

const DOWNLOAD_TIMEOUT_MS = 60_000;

export class ImageDownloadError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ImageDownloadError";
    this.status = status;
  }
}

/**
 * Server-side image download. The host is pinned to the store's CDN so the
 * routes that use this cannot be made to fetch arbitrary URLs.
 */
export async function downloadImage(
  url: string | undefined,
  source: { hostSuffix: string; company: string; store: string }
): Promise<{ data: Buffer; contentType: string }> {
  let parsed: URL;
  try {
    parsed = new URL(url ?? "");
  } catch {
    throw new ImageDownloadError("Invalid image URL.", 400);
  }

  if (
    parsed.protocol !== "https:" ||
    !parsed.hostname.endsWith(source.hostSuffix)
  ) {
    throw new ImageDownloadError(
      `Only ${source.store} image assets can be downloaded.`,
      400
    );
  }

  const response = await fetchWithTimeout(
    parsed.toString(),
    { cache: "no-store", redirect: "error" },
    DOWNLOAD_TIMEOUT_MS
  );
  if (!response.ok) {
    throw new ImageDownloadError(
      `${source.company} returned ${response.status} for this image.`,
      502
    );
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.startsWith("image/")) {
    throw new ImageDownloadError(
      `${source.company} did not return an image.`,
      502
    );
  }

  return { data: Buffer.from(await response.arrayBuffer()), contentType };
}
