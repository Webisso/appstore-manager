import { NextResponse } from "next/server";
import { downloadPlayAsset } from "@/lib/google-play/screenshots";
import { ImageDownloadError } from "@/lib/image/download-image";

/** Downloads one Play screenshot; the browser cannot read its pixels itself. */
export async function POST(request: Request) {
  try {
    const { url } = (await request.json()) as { url?: string };
    const asset = await downloadPlayAsset(url);

    return new NextResponse(new Uint8Array(asset.data), {
      headers: { "Content-Type": asset.contentType, "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to download image.";
    return NextResponse.json(
      { error: message },
      { status: error instanceof ImageDownloadError ? error.status : 500 }
    );
  }
}
