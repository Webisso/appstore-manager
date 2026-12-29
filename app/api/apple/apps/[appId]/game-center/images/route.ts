import { NextResponse } from "next/server";
import { AppleApiClientError } from "@/lib/apple/client";
import { uploadMissingAchievementImages } from "@/lib/apple/game-center-images";
import type { AppleCredentials } from "@/lib/apple/types";

interface RequestBody extends AppleCredentials {
  achievementId?: string;
  fileName?: string;
  imageBase64?: string;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as RequestBody;
    const { issuerId, keyId, privateKey, achievementId, fileName, imageBase64 } =
      body;

    if (!issuerId || !keyId || !privateKey) {
      return NextResponse.json(
        { error: "Credentials are required." },
        { status: 400 }
      );
    }
    if (!achievementId || !fileName || !imageBase64) {
      return NextResponse.json(
        { error: "Achievement ID and image are required." },
        { status: 400 }
      );
    }

    const result = await uploadMissingAchievementImages(
      { issuerId, keyId, privateKey, label: body.label },
      achievementId,
      fileName,
      Buffer.from(imageBase64, "base64")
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
      error instanceof Error
        ? error.message
        : "Failed to upload achievement images.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
