import { NextResponse } from "next/server";
import { GooglePlayPublisherError } from "@/lib/google-play/publisher";
import { fetchPlayScreenshots } from "@/lib/google-play/screenshots";
import {
  PLAY_SCREENSHOT_TYPES,
  type PlayScreenshotType,
} from "@/lib/google-play/types";

interface RequestBody {
  serviceAccountJson?: string;
  languages?: string[];
  imageTypes?: PlayScreenshotType[];
}

/** Lists the screenshots of the given languages, in store order. */
export async function POST(
  request: Request,
  context: { params: Promise<{ packageName: string }> }
) {
  try {
    const { packageName } = await context.params;
    const body = (await request.json()) as RequestBody;
    const imageTypes = body.imageTypes ?? [...PLAY_SCREENSHOT_TYPES];

    if (
      !body.serviceAccountJson?.trim() ||
      !body.languages?.length ||
      !imageTypes.every((type) => PLAY_SCREENSHOT_TYPES.includes(type))
    ) {
      return NextResponse.json(
        { error: "Google Play credentials and languages are required." },
        { status: 400 }
      );
    }

    const screenshots = await fetchPlayScreenshots(
      { serviceAccountJson: body.serviceAccountJson.trim() },
      decodeURIComponent(packageName),
      body.languages,
      imageTypes
    );
    return NextResponse.json({ screenshots });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load screenshots.";
    return NextResponse.json(
      { error: message },
      { status: error instanceof GooglePlayPublisherError ? error.status : 500 }
    );
  }
}
