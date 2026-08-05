import { NextResponse } from "next/server";
import { testGooglePlayConnection } from "@/lib/google-play/apps";

export async function POST(request: Request) {
  try {
    const { serviceAccountJson } = (await request.json()) as {
      serviceAccountJson?: string;
    };

    if (!serviceAccountJson?.trim()) {
      return NextResponse.json(
        { error: "Service account JSON is required." },
        { status: 400 }
      );
    }

    const result = await testGooglePlayConnection({
      serviceAccountJson: serviceAccountJson.trim(),
    });

    return NextResponse.json({ verified: true, appCount: result.appCount });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Verification failed.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
