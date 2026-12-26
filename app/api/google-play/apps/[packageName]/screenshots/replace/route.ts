import { NextResponse } from "next/server";
import { GooglePlayPublisherError } from "@/lib/google-play/publisher";
import { replacePlayScreenshot } from "@/lib/google-play/screenshots";
import { ReviewInProgressError } from "@/lib/google-play/transfer-edit";
import {
  PLAY_SCREENSHOT_TYPES,
  type PlayScreenshotType,
} from "@/lib/google-play/types";

interface RequestBody {
  serviceAccountJson?: string;
  language?: string;
  imageType?: PlayScreenshotType;
  index?: number;
  key?: string;
  /** Transparent PNG with the paint strokes. */
  overlayBase64?: string;
  /** Cancel a review in progress and resubmit everything together. */
  replaceReview?: boolean;
}

/** Paints over one screenshot of one language and saves it on Google Play. */
export async function POST(
  request: Request,
  context: { params: Promise<{ packageName: string }> }
) {
  try {
    const { packageName } = await context.params;
    const body = (await request.json()) as RequestBody;
    const { language, imageType, index, key, overlayBase64 } = body;

    if (
      !body.serviceAccountJson?.trim() ||
      !language ||
      !imageType ||
      !PLAY_SCREENSHOT_TYPES.includes(imageType) ||
      index === undefined ||
      !key ||
      !overlayBase64
    ) {
      return NextResponse.json(
        { error: "Credentials, screenshot and paint layer are required." },
        { status: 400 }
      );
    }

    return NextResponse.json(
      await replacePlayScreenshot(
        { serviceAccountJson: body.serviceAccountJson.trim() },
        decodeURIComponent(packageName),
        {
          language,
          imageType,
          index,
          key,
          overlay: Buffer.from(overlayBase64, "base64"),
        },
        body.replaceReview ?? false
      )
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to replace screenshot.";
    if (error instanceof ReviewInProgressError) {
      return NextResponse.json(
        { error: message, reviewInProgress: true },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: message },
      { status: error instanceof GooglePlayPublisherError ? error.status : 500 }
    );
  }
}
