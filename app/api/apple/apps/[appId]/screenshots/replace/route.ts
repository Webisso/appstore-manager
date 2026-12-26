import { NextResponse } from "next/server";
import { AppleAssetError } from "@/lib/apple/asset-download";
import { AppleApiClientError } from "@/lib/apple/client";
import {
  replaceScreenshot,
  ScreenshotChangedError,
} from "@/lib/apple/screenshot-replace";
import type { AppleCredentials } from "@/lib/apple/types";

interface RequestBody extends AppleCredentials {
  setId?: string;
  screenshotId?: string;
  /** Transparent PNG with the paint strokes. */
  overlayBase64?: string;
}

/** Paints over one screenshot and keeps its position in the set. */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as RequestBody;
    const { issuerId, keyId, privateKey, label } = body;
    const { setId, screenshotId, overlayBase64 } = body;

    if (
      !issuerId ||
      !keyId ||
      !privateKey ||
      !setId ||
      !screenshotId ||
      !overlayBase64
    ) {
      return NextResponse.json(
        { error: "Credentials, screenshot and paint layer are required." },
        { status: 400 }
      );
    }

    return NextResponse.json(
      await replaceScreenshot(
        { issuerId, keyId, privateKey, label },
        { setId, screenshotId, overlay: Buffer.from(overlayBase64, "base64") }
      )
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to replace screenshot.";
    const status =
      error instanceof AppleApiClientError || error instanceof AppleAssetError
        ? error.status
        : error instanceof ScreenshotChangedError
          ? 409
          : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
