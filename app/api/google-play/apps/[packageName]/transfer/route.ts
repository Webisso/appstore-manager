import { NextResponse } from "next/server";
import { GooglePlayPublisherError } from "@/lib/google-play/publisher";
import {
  ReviewInProgressError,
  transferLocale,
  type TransferPayload,
} from "@/lib/google-play/transfer-edit";
import type { PhoneFit } from "@/lib/google-play/transfer";

interface RequestBody {
  serviceAccountJson?: string;
  item?: TransferPayload;
  phoneFit?: PhoneFit;
  /** Cancel a review in progress and resubmit everything together. */
  replaceReview?: boolean;
}

/** Uploads one language's store listing and saves it on Google Play. */
export async function POST(
  request: Request,
  context: { params: Promise<{ packageName: string }> }
) {
  try {
    const { packageName } = await context.params;
    const body = (await request.json()) as RequestBody;

    if (!body.serviceAccountJson?.trim()) {
      return NextResponse.json(
        { error: "Google Play credentials are required." },
        { status: 400 }
      );
    }
    if (!body.item?.language) {
      return NextResponse.json(
        { error: "Listing language is required." },
        { status: 400 }
      );
    }

    return NextResponse.json(
      await transferLocale(
        { serviceAccountJson: body.serviceAccountJson.trim() },
        decodeURIComponent(packageName),
        body.item,
        {
          phoneFit: body.phoneFit ?? "original",
          replaceReview: body.replaceReview ?? false,
        }
      )
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Transfer failed.";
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
