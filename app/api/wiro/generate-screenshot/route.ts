import { NextResponse } from "next/server";
import { generateWiroLocalizedScreenshot } from "@/lib/wiro/generate-screenshot";

interface RequestBody {
  apiKey: string;
  apiSecret?: string;
  model: string;
  sourceImageUrl: string;
  sourceLocale: string;
  targetLocale: string;
  displayType: string;
  displayLabel: string;
  screenshotIndex: number;
  totalInSet: number;
  sourceWidth: number;
  sourceHeight: number;
  customInstructions?: string;
  promptTemplate?: string;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as RequestBody;
    const {
      apiKey,
      apiSecret,
      model,
      sourceImageUrl,
      sourceLocale,
      targetLocale,
      displayType,
      displayLabel,
      screenshotIndex,
      totalInSet,
      sourceWidth,
      sourceHeight,
      customInstructions,
      promptTemplate,
    } = body;

    if (
      !apiKey?.trim() ||
      !model ||
      !sourceImageUrl ||
      !sourceLocale ||
      !targetLocale ||
      !displayType ||
      !displayLabel ||
      !screenshotIndex ||
      !totalInSet ||
      !sourceWidth ||
      !sourceHeight
    ) {
      return NextResponse.json(
        { error: "Missing required fields for screenshot generation." },
        { status: 400 }
      );
    }

    const result = await generateWiroLocalizedScreenshot({
      credentials: { apiKey: apiKey.trim(), apiSecret: apiSecret?.trim() },
      model,
      sourceImageUrl,
      sourceLocale,
      targetLocale,
      displayType,
      displayLabel,
      screenshotIndex,
      totalInSet,
      sourceWidth,
      sourceHeight,
      customInstructions,
      promptTemplate,
    });

    return NextResponse.json(result);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Screenshot generation failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
