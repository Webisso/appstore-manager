import { readFile } from "fs/promises";
import path from "path";
import { getLocalePromptLabel } from "@/lib/locale-display";

const cachedPrompts = new Map<string, string>();

async function loadPromptFile(fileName: string): Promise<string> {
  let prompt = cachedPrompts.get(fileName);
  if (prompt === undefined) {
    prompt = await readFile(
      path.join(process.cwd(), "public/prompts", fileName),
      "utf-8"
    );
    cachedPrompts.set(fileName, prompt);
  }
  return prompt;
}

export interface ScreenshotPromptInput {
  sourceLocale: string;
  targetLocale: string;
  displayType: string;
  displayLabel: string;
  screenshotIndex: number;
  totalInSet: number;
  sourceWidth: number;
  sourceHeight: number;
  customInstructions?: string;
  /** User-edited prompt from Settings; the bundled default is used when empty. */
  promptTemplate?: string;
}

/**
 * Builds the final prompt for one screenshot. A run whose target locale is its
 * own source edits the image instead of localizing it, so it gets the edit prompt.
 */
export async function resolveScreenshotPrompt(
  input: ScreenshotPromptInput
): Promise<string> {
  const isEdit =
    input.sourceLocale.toLowerCase() === input.targetLocale.toLowerCase();
  const template =
    input.promptTemplate?.trim() ||
    (await loadPromptFile(
      isEdit ? "screenshot-edit.txt" : "screenshot-localization.txt"
    ));

  return buildScreenshotLocalizationPrompt(template, input);
}

export function buildScreenshotLocalizationPrompt(
  template: string,
  input: ScreenshotPromptInput
): string {
  const custom =
    input.customInstructions?.trim() ||
    "(No additional instructions — follow the rules above.)";

  return template
    .replaceAll("{{SOURCE_LOCALE_LABEL}}", getLocalePromptLabel(input.sourceLocale))
    .replaceAll("{{TARGET_LOCALE_LABEL}}", getLocalePromptLabel(input.targetLocale))
    .replaceAll("{{DISPLAY_TYPE}}", input.displayType)
    .replaceAll("{{DISPLAY_LABEL}}", input.displayLabel)
    .replaceAll("{{SCREENSHOT_INDEX}}", String(input.screenshotIndex))
    .replaceAll("{{TOTAL_IN_SET}}", String(input.totalInSet))
    .replaceAll("{{SOURCE_WIDTH}}", String(input.sourceWidth))
    .replaceAll("{{SOURCE_HEIGHT}}", String(input.sourceHeight))
    .replaceAll("{{CUSTOM_INSTRUCTIONS}}", custom);
}
