import { NextResponse } from "next/server";
import {
  fetchGameCenterAchievements,
  importGameCenterAchievements,
} from "@/lib/apple/game-center";
import { parseGameCenterImportJson } from "@/lib/apple/game-center-import";
import type {
  AppleCredentials,
  GameCenterAchievementImportItem,
} from "@/lib/apple/types";
import { AppleApiClientError } from "@/lib/apple/client";

interface RequestBody extends AppleCredentials {
  appId?: string;
  importFile?: unknown;
  achievements?: GameCenterAchievementImportItem[];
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

    const credentials = { issuerId, keyId, privateKey, label: body.label };

    let items: GameCenterAchievementImportItem[];
    if (body.importFile !== undefined) {
      items = parseGameCenterImportJson(body.importFile).achievements;
    } else if (body.achievements?.length) {
      items = parseGameCenterImportJson({
        version: 1,
        achievements: body.achievements,
      }).achievements;
    } else {
      return NextResponse.json(
        { error: "Import data is required." },
        { status: 400 }
      );
    }

    const existing = await fetchGameCenterAchievements(credentials, appId);
    const existingVendorIds = new Set(
      existing.achievements.map((a) => a.vendorIdentifier)
    );

    const results = await importGameCenterAchievements(
      credentials,
      appId,
      items,
      existingVendorIds
    );

    return NextResponse.json({ results });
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
        : "Failed to import Game Center achievements.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
