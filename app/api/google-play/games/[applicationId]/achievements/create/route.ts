import { NextResponse } from "next/server";
import type { PlayAchievementDraft } from "@/lib/google-play/achievement-transfer";
import { createPlayAchievement } from "@/lib/google-play/achievements";
import { GooglePlayPublisherError } from "@/lib/google-play/publisher";

interface RequestBody {
  serviceAccountJson?: string;
  draft?: PlayAchievementDraft;
}

/** Creates one achievement as a draft in a Play Games Services project. */
export async function POST(
  request: Request,
  context: { params: Promise<{ applicationId: string }> }
) {
  try {
    const { applicationId } = await context.params;
    const body = (await request.json()) as RequestBody;

    if (!body.serviceAccountJson?.trim()) {
      return NextResponse.json(
        { error: "Google Play credentials are required." },
        { status: 400 }
      );
    }
    if (!body.draft?.names?.length) {
      return NextResponse.json(
        { error: "The achievement needs a name." },
        { status: 400 }
      );
    }

    const id = await createPlayAchievement(
      { serviceAccountJson: body.serviceAccountJson.trim() },
      decodeURIComponent(applicationId),
      body.draft
    );
    return NextResponse.json({ id });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to create achievement.";
    return NextResponse.json(
      { error: message },
      { status: error instanceof GooglePlayPublisherError ? error.status : 500 }
    );
  }
}
