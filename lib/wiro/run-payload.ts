/** One input definition from Wiro's `/Tool/Detail` `parameters[].items`. */
export interface WiroParameterItem {
  id?: string;
  type?: string;
  required?: boolean;
  defaultvalue?: unknown;
  options?: Array<{ text?: string; value?: string }>;
}

export interface WiroRunPayloadInput {
  prompt: string;
  imageUrl: string;
  sourceWidth: number;
  sourceHeight: number;
}

const FILE_TYPES = new Set(["fileinput", "multifileinput", "combinefileinput"]);
const ASPECT_RATIO_ID = /^(aspect[_-]?ratio|ratio)$/i;
const MATCH_SOURCE_OPTIONS = ["match_input_image", "auto"];

function isFileParam(item: WiroParameterItem): boolean {
  return FILE_TYPES.has(item.type ?? "");
}

function findPromptParam(items: WiroParameterItem[]): WiroParameterItem | undefined {
  return (
    items.find((item) => item.id === "prompt") ??
    items.find((item) => item.type === "textarea" && item.required) ??
    items.find((item) => item.type === "textarea")
  );
}

function findImageParam(items: WiroParameterItem[]): WiroParameterItem | undefined {
  const candidates = items.filter(
    (item) => isFileParam(item) && !/mask/i.test(item.id ?? "")
  );
  return (
    candidates.find((item) => /image/i.test(item.id ?? "")) ?? candidates[0]
  );
}

function parseRatio(value: string): number | null {
  const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(value.trim());
  if (!match) return null;
  const height = Number(match[2]);
  return height > 0 ? Number(match[1]) / height : null;
}

/** Picks the option that keeps the source screenshot's proportions. */
function pickAspectRatio(
  item: WiroParameterItem,
  sourceRatio: number
): string | undefined {
  const values = (item.options ?? [])
    .map((option) => option.value)
    .filter((value): value is string => Boolean(value));

  for (const preferred of MATCH_SOURCE_OPTIONS) {
    if (values.includes(preferred)) return preferred;
  }

  let best: string | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const value of values) {
    const ratio = parseRatio(value);
    if (ratio === null) continue;
    const distance = Math.abs(Math.log(ratio / sourceRatio));
    if (distance < bestDistance) {
      best = value;
      bestDistance = distance;
    }
  }
  return best;
}

function roundToMultiple(value: number, multiple: number): number {
  return Math.max(multiple, Math.round(value / multiple) * multiple);
}

function hasValue(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/**
 * Builds the JSON body for `POST /Run/{owner}/{model}` from the model's own
 * parameter schema: the prompt, the source screenshot as a reference image,
 * an aspect ratio that matches the source, and the model's defaults for the rest.
 */
export function buildWiroRunPayload(
  items: WiroParameterItem[],
  input: WiroRunPayloadInput
): Record<string, unknown> {
  const promptParam = findPromptParam(items);
  if (!promptParam?.id) {
    throw new Error("The selected Wiro model does not accept a text prompt.");
  }

  const imageParam = findImageParam(items);
  if (!imageParam?.id) {
    throw new Error(
      "The selected Wiro model does not accept a reference image. Choose an image editing model in Settings."
    );
  }

  const sourceRatio = input.sourceWidth / input.sourceHeight;
  const payload: Record<string, unknown> = {};

  const widthParam = items.find((item) => item.id === "width");
  const heightParam = items.find((item) => item.id === "height");
  const hasPixelSize = Boolean(widthParam && heightParam);

  for (const item of items) {
    if (!item.id || isFileParam(item)) continue;
    if (item.id === promptParam.id) continue;
    if (hasPixelSize && (item.id === "width" || item.id === "height")) continue;

    if (item.type === "select" && ASPECT_RATIO_ID.test(item.id)) {
      const ratio = pickAspectRatio(item, sourceRatio);
      if (ratio) {
        payload[item.id] = ratio;
        continue;
      }
    }

    if (hasValue(item.defaultvalue)) {
      payload[item.id] = item.defaultvalue;
    }
  }

  if (hasPixelSize) {
    const longSide = Math.max(
      Number(widthParam?.defaultvalue) || 1024,
      Number(heightParam?.defaultvalue) || 1024
    );
    const width = sourceRatio >= 1 ? longSide : longSide * sourceRatio;
    const height = sourceRatio >= 1 ? longSide / sourceRatio : longSide;
    payload.width = roundToMultiple(width, 16);
    payload.height = roundToMultiple(height, 16);
  }

  payload[promptParam.id] = input.prompt;

  if (imageParam.type === "combinefileinput") {
    payload[imageParam.id] = [input.imageUrl];
  } else if (imageParam.type === "fileinput") {
    payload[imageParam.id] = "";
    payload[`${imageParam.id}Url`] = input.imageUrl;
  } else if (imageParam.id.endsWith("Multiple")) {
    payload[imageParam.id] = "";
    payload[imageParam.id.replace(/Multiple$/, "UrlMultiple")] = input.imageUrl;
  } else {
    payload[imageParam.id] = input.imageUrl;
  }

  return payload;
}
