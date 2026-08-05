import { NextResponse } from "next/server";
import { fetchGameCenterAchievements } from "@/lib/apple/game-center";
import type { AppleCredentials } from "@/lib/apple/types";
import { AppleApiClientError } from "@/lib/apple/client";

interface RequestBody extends AppleCredentials {
  appId?: string;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ appId: string }> }
) {
  try {
    const { appId: routeAppId } = await context.params;
    const body = (await request.json()) as RequestBody;
    const { issuerId, keyId, privateKey } = body;
    const appId = body.appId ?? routeAppId;

    if (!issuerId || !keyId || !privateKey) {
      return NextResponse.json(
        { error: "Credentials are required." },
        { status: 400 }
      );
    }

    if (!appId) {
      return NextResponse.json({ error: "App ID is required." }, { status: 400 });
    }

    const payload = await fetchGameCenterAchievements(
      { issuerId, keyId, privateKey, label: body.label },
      appId
    );

    return NextResponse.json(payload);
  } catch (error) {
    if (error instanceof AppleApiClientError) {
      return NextResponse.json(
        { error: error.message, details: error.details },
        { status: error.status }
      );
    }

    const message =
      error instanceof Error
        ? error.message
        : "Failed to load Game Center achievements.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
