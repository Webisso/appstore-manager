import { NextResponse } from "next/server";
import { savePlayStoreListing } from "@/lib/google-play/listings";
import type {
  GooglePlayCredentials,
  PlayStoreListingSavePayload,
} from "@/lib/google-play/types";
import { GooglePlayPublisherError } from "@/lib/google-play/publisher";

interface RequestBody extends GooglePlayCredentials {
  packageName?: string;
  listing?: PlayStoreListingSavePayload;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ packageName: string }> }
) {
  try {
    const { packageName: routePackage } = await context.params;
    const body = (await request.json()) as RequestBody;
    const packageName = decodeURIComponent(
      body.packageName ?? routePackage ?? ""
    );

    if (!body.serviceAccountJson?.trim()) {
      return NextResponse.json(
        { error: "Google Play credentials are required." },
        { status: 400 }
      );
    }

    if (!packageName) {
      return NextResponse.json(
        { error: "Package name is required." },
        { status: 400 }
      );
    }

    const listing = body.listing;
    if (!listing?.language) {
      return NextResponse.json(
        { error: "Listing language is required." },
        { status: 400 }
      );
    }

    const saved = await savePlayStoreListing(
      { serviceAccountJson: body.serviceAccountJson.trim(), label: body.label },
      packageName,
      listing
    );

    return NextResponse.json({ listing: saved });
  } catch (error) {
    if (error instanceof GooglePlayPublisherError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    const message =
      error instanceof Error
        ? error.message
        : "Failed to save Google Play store listing.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
