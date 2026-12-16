import { NextResponse } from "next/server";
import { AppleAssetError, downloadAppleAsset } from "@/lib/apple/asset-download";

/**
 * Downloads one screenshot asset for the backup export. The browser cannot
 * read these bytes itself (no CORS), so the server fetches them.
 */
export async function POST(request: Request) {
  try {
    const { url } = (await request.json()) as { url?: string };
    const asset = await downloadAppleAsset(url);

    return new NextResponse(new Uint8Array(asset.data), {
      headers: { "Content-Type": asset.contentType, "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to download image.";
    return NextResponse.json(
      { error: message },
      { status: error instanceof AppleAssetError ? error.status : 500 }
    );
  }
}
