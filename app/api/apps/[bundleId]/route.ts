import { NextResponse } from "next/server";
import {
  fetchUnifiedApps,
  findUnifiedAppByIosId,
} from "@/lib/apps/unified";
import type { AppleCredentials } from "@/lib/apple/types";
import type { GooglePlayCredentials } from "@/lib/google-play/types";
import { AppleApiClientError } from "@/lib/apple/client";
import { GooglePlayClientError } from "@/lib/google-play/client";

interface RequestBody {
  bundleId?: string;
  issuerId?: string;
  keyId?: string;
  privateKey?: string;
  label?: string;
  serviceAccountJson?: string;
  playLabel?: string;
}

function parseAppleCredentials(body: RequestBody): AppleCredentials | undefined {
  const { issuerId, keyId, privateKey, label } = body;
  if (!issuerId || !keyId || !privateKey) return undefined;
  return { issuerId, keyId, privateKey, label };
}

function parseGooglePlayCredentials(
  body: RequestBody
): GooglePlayCredentials | undefined {
  if (!body.serviceAccountJson?.trim()) return undefined;
  return {
    serviceAccountJson: body.serviceAccountJson.trim(),
    label: body.playLabel,
  };
}

export async function POST(
  request: Request,
  context: { params: Promise<{ bundleId: string }> }
) {
  try {
    const { bundleId: routeBundleId } = await context.params;
    const body = (await request.json()) as RequestBody;
    const apple = parseAppleCredentials(body);
    const googlePlay = parseGooglePlayCredentials(body);
    const lookupKey = decodeURIComponent(body.bundleId ?? routeBundleId ?? "");

    if (!lookupKey) {
      return NextResponse.json(
        { error: "Bundle ID is required." },
        { status: 400 }
      );
    }

    if (!apple && !googlePlay) {
      return NextResponse.json(
        { error: "At least one platform connection is required." },
        { status: 400 }
      );
    }

    const apps = await fetchUnifiedApps({ apple, googlePlay });
    const byBundle = apps.find(
      (app) => app.bundleId.toLowerCase() === lookupKey.toLowerCase()
    );
    const app =
      byBundle ??
      findUnifiedAppByIosId(apps, lookupKey) ??
      null;

    if (!app) {
      return NextResponse.json({ error: "App not found." }, { status: 404 });
    }

    return NextResponse.json({ app });
  } catch (error) {
    if (error instanceof AppleApiClientError) {
      return NextResponse.json(
        { error: error.message, details: error.details },
        { status: error.status }
      );
    }

    if (error instanceof GooglePlayClientError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    const message =
      error instanceof Error ? error.message : "Failed to look up app.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
