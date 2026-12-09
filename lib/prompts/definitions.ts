export type PromptId =
  | "screenshot-localization"
  | "screenshot-edit"
  | "metadata-translation"
  | "metadata-limit-correction";

export interface PromptDefinition {
  id: PromptId;
  title: string;
  description: string;
  /** File under `public/prompts/` that holds the default text. */
  fileName: string;
  /** `{{PLACEHOLDER}}` names the app fills in before sending the prompt. */
  placeholders: string[];
}

const SCREENSHOT_PLACEHOLDERS = [
  "SOURCE_LOCALE_LABEL",
  "TARGET_LOCALE_LABEL",
  "DISPLAY_TYPE",
  "DISPLAY_LABEL",
  "SCREENSHOT_INDEX",
  "TOTAL_IN_SET",
  "SOURCE_WIDTH",
  "SOURCE_HEIGHT",
  "CUSTOM_INSTRUCTIONS",
];

export const PROMPT_DEFINITIONS: PromptDefinition[] = [
  {
    id: "screenshot-localization",
    title: "Screenshot localization",
    description:
      "Used when AI recreates a source-language screenshot for another language.",
    fileName: "screenshot-localization.txt",
    placeholders: SCREENSHOT_PLACEHOLDERS,
  },
  {
    id: "screenshot-edit",
    title: "Screenshot edit",
    description:
      "Used when AI Generate runs on the source language itself to restyle its screenshots (for example a seasonal theme).",
    fileName: "screenshot-edit.txt",
    placeholders: SCREENSHOT_PLACEHOLDERS,
  },
  {
    id: "metadata-translation",
    title: "Metadata translation",
    description:
      "Used by Auto Translate for the name, subtitle, description, keywords and release notes.",
    fileName: "metadata-translation.txt",
    placeholders: [
      "SOURCE_LOCALE",
      "TARGET_LOCALE",
      "SOURCE_LOCALE_LABEL",
      "TARGET_LOCALE_LABEL",
      "PARTIAL_TASK_NOTE",
      "LIMIT_TABLE_ROWS",
      "SOURCE_SECTIONS",
      "FIELD_RULES",
      "OUTPUT_JSON_FIELDS",
    ],
  },
  {
    id: "metadata-limit-correction",
    title: "Metadata limit correction",
    description:
      "Used to shorten a translation that went over an App Store character limit.",
    fileName: "metadata-limit-correction.txt",
    placeholders: [
      "TARGET_LOCALE",
      "TARGET_LOCALE_LABEL",
      "LIMIT_NAME",
      "LIMIT_SUBTITLE",
      "LIMIT_DESCRIPTION",
      "LIMIT_KEYWORDS",
      "WHATSNEW_LIMIT_ROW",
      "VIOLATIONS",
      "CURRENT_SECTIONS",
      "OUTPUT_JSON_FIELDS",
    ],
  },
];

/** A screenshot run whose target is its own source is an edit, not a localization. */
export function screenshotPromptId(
  sourceLocale: string,
  targetLocale: string
): PromptId {
  return sourceLocale.toLowerCase() === targetLocale.toLowerCase()
    ? "screenshot-edit"
    : "screenshot-localization";
}
