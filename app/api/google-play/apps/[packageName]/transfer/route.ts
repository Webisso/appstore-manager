import { NextResponse } from "next/server";
import { deleteEdit, insertEdit } from "@/lib/google-play/listings";
import { GooglePlayPublisherError } from "@/lib/google-play/publisher";
import {
  publishTransfer,
  stageLocale,
  StageError,
  type StagePayload,
} from "@/lib/google-play/transfer-edit";
import type { PhoneFit } from "@/lib/google-play/transfer";

interface RequestBody {
  serviceAccountJson?: string;
  action?: "start" | "stage" | "publish" | "discard";
  editId?: string;
  item?: StagePayload;
  phoneFit?: PhoneFit;
}

/**
 * Moves a whole store listing in one Google Play edit: start → stage each
 * locale → publish (or discard).
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ packageName: string }> }
) {
  try {
    const { packageName: routePackage } = await context.params;
    const packageName = decodeURIComponent(routePackage);
    const body = (await request.json()) as RequestBody;

    if (!body.serviceAccountJson?.trim()) {
      return NextResponse.json(
        { error: "Google Play credentials are required." },
        { status: 400 }
      );
    }
    const credentials = { serviceAccountJson: body.serviceAccountJson.trim() };

    if (body.action === "start") {
      return NextResponse.json({
        editId: await insertEdit(credentials, packageName),
      });
    }

    if (!body.editId) {
      return NextResponse.json({ error: "Edit ID is required." }, { status: 400 });
    }

    switch (body.action) {
      case "stage": {
        if (!body.item?.language) {
          return NextResponse.json(
            { error: "Listing language is required." },
            { status: 400 }
          );
        }
        return NextResponse.json(
          await stageLocale(
            credentials,
            packageName,
            body.editId,
            body.item,
            body.phoneFit ?? "original"
          )
        );
      }
      case "publish":
        return NextResponse.json(
          await publishTransfer(credentials, packageName, body.editId)
        );
      case "discard":
        await deleteEdit(credentials, packageName, body.editId);
        return NextResponse.json({ discarded: true });
      default:
        return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Transfer failed.";
    return NextResponse.json(
      {
        error: message,
        ...(error instanceof StageError ? { touched: error.touched } : {}),
      },
      { status: error instanceof GooglePlayPublisherError ? error.status : 500 }
    );
  }
}
