import { NextResponse } from "next/server";
import { fetchPlayAchievements } from "@/lib/google-play/achievements";
import { GooglePlayPublisherError } from "@/lib/google-play/publisher";

interface RequestBody {
  serviceAccountJson?: string;
}

/** Lists the achievements of a Play Games Services project. */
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

    const achievements = await fetchPlayAchievements(
      { serviceAccountJson: body.serviceAccountJson.trim() },
      decodeURIComponent(applicationId)
    );
    return NextResponse.json({ achievements });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load achievements.";
    return NextResponse.json(
      { error: message },
      { status: error instanceof GooglePlayPublisherError ? error.status : 500 }
    );
  }
}
