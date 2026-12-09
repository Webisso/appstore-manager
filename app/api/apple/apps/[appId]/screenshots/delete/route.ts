import { NextResponse } from "next/server";
import { appleFetch, AppleApiClientError } from "@/lib/apple/client";
import type { AppleCredentials } from "@/lib/apple/types";

interface RequestBody extends AppleCredentials {
  screenshotIds: string[];
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as RequestBody;
    const { issuerId, keyId, privateKey, label, screenshotIds } = body;

    if (
      !issuerId ||
      !keyId ||
      !privateKey ||
      !Array.isArray(screenshotIds) ||
      screenshotIds.length === 0
    ) {
      return NextResponse.json(
        { error: "Credentials and screenshot IDs are required." },
        { status: 400 }
      );
    }

    const credentials = { issuerId, keyId, privateKey, label };
    for (const id of screenshotIds) {
      await appleFetch<void>(
        credentials,
        `/appScreenshots/${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
    }

    return NextResponse.json({ deleted: screenshotIds.length });
  } catch (error) {
    if (error instanceof AppleApiClientError) {
      return NextResponse.json(
        { error: error.message, details: error.details },
        { status: error.status }
      );
    }

    const message =
      error instanceof Error ? error.message : "Failed to delete screenshots.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
