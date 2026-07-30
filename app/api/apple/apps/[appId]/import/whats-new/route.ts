import { NextResponse } from "next/server";
import { saveWhatsNewOnly } from "@/lib/apple/localizations";
import type { AppleCredentials } from "@/lib/apple/types";
import { AppleApiClientError } from "@/lib/apple/client";

interface RequestBody extends AppleCredentials {
  versionLocalizationId?: string;
  versionId?: string;
  locale: string;
  whatsNew: string;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as RequestBody;
    const {
      issuerId,
      keyId,
      privateKey,
      versionLocalizationId,
      versionId,
      locale,
      whatsNew,
    } = body;

    if (!issuerId || !keyId || !privateKey) {
      return NextResponse.json(
        { error: "Credentials are required." },
        { status: 400 }
      );
    }

    if (!locale) {
      return NextResponse.json(
        { error: "Locale is required." },
        { status: 400 }
      );
    }

    if (!versionLocalizationId && !versionId) {
      return NextResponse.json(
        {
          error: "Version localization ID or version ID is required.",
        },
        { status: 400 }
      );
    }

    const result = await saveWhatsNewOnly(
      { issuerId, keyId, privateKey, label: body.label },
      { locale, versionLocalizationId, versionId, whatsNew }
    );

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof AppleApiClientError) {
      return NextResponse.json(
        { error: error.message, details: error.details },
        { status: error.status }
      );
    }

    const message =
      error instanceof Error ? error.message : "Failed to update version notes.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
