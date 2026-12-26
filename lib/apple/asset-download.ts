import { downloadImage } from "@/lib/image/download-image";

export { ImageDownloadError as AppleAssetError } from "@/lib/image/download-image";

/** Apple serves App Store Connect image assets from this CDN only. */
export function downloadAppleAsset(
  url: string | undefined
): Promise<{ data: Buffer; contentType: string }> {
  return downloadImage(url, {
    hostSuffix: ".mzstatic.com",
    company: "Apple",
    store: "App Store Connect",
  });
}
