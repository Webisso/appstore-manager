import { NextResponse } from "next/server";
import { AppleAssetError, downloadAppleAsset } from "@/lib/apple/asset-download";
import type { PhoneFit, PlayImageKind } from "@/lib/google-play/transfer";
import { toPlayImage } from "@/lib/image/play-image";

/** Returns an App Store image exactly as it would be uploaded to Google Play. */
export async function POST(request: Request) {
  try {
    const { url, kind, phoneFit } = (await request.json()) as {
      url?: string;
      kind?: PlayImageKind;
      phoneFit?: PhoneFit;
    };
    if (kind !== "phone" && kind !== "tablet" && kind !== "icon") {
      return NextResponse.json({ error: "Unknown image kind." }, { status: 400 });
    }

    const asset = await downloadAppleAsset(url);
    const image = await toPlayImage(asset.data, kind, phoneFit ?? "original");
    return new NextResponse(new Uint8Array(image.data), {
      headers: {
        "Content-Type": image.contentType,
        "Cache-Control": "no-store",
        "X-Image-Size": `${image.width}x${image.height}`,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to convert image.";
    return NextResponse.json(
      { error: message },
      { status: error instanceof AppleAssetError ? error.status : 500 }
    );
  }
}
