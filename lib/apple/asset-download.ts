import { fetchWithTimeout } from "@/lib/async-timeout";

/** Apple serves App Store Connect image assets from this CDN only. */
const ALLOWED_HOST_SUFFIX = ".mzstatic.com";
const DOWNLOAD_TIMEOUT_MS = 60_000;

export class AppleAssetError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "AppleAssetError";
    this.status = status;
  }
}

/**
 * Server-side image download. The host is pinned to Apple's CDN so the routes
 * that use this cannot be made to fetch arbitrary URLs.
 */
export async function downloadAppleAsset(
  url: string | undefined
): Promise<{ data: Buffer; contentType: string }> {
  let parsed: URL;
  try {
    parsed = new URL(url ?? "");
  } catch {
    throw new AppleAssetError("Invalid image URL.", 400);
  }

  if (
    parsed.protocol !== "https:" ||
    !parsed.hostname.endsWith(ALLOWED_HOST_SUFFIX)
  ) {
    throw new AppleAssetError(
      "Only App Store Connect image assets can be downloaded.",
      400
    );
  }

  const response = await fetchWithTimeout(
    parsed.toString(),
    { cache: "no-store", redirect: "error" },
    DOWNLOAD_TIMEOUT_MS
  );
  if (!response.ok) {
    throw new AppleAssetError(
      `Apple returned ${response.status} for this image.`,
      502
    );
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.startsWith("image/")) {
    throw new AppleAssetError("Apple did not return an image.", 502);
  }

  return { data: Buffer.from(await response.arrayBuffer()), contentType };
}
