import {
  generateScreenshotFromApi,
  getGeminiSettings,
  type GenerateScreenshotRequest,
} from "@/lib/gemini/settings";
import {
  generateWiroScreenshotFromApi,
  getWiroSettings,
} from "@/lib/wiro/settings";

import { screenshotPromptId } from "@/lib/prompts/definitions";
import { getPromptOverride } from "@/lib/prompts/storage";

export type ImageProviderId = "gemini" | "wiro";

/** A provider that is verified and has an image model selected in Settings. */
export interface ImageProviderConfig {
  id: ImageProviderId;
  label: string;
  apiKey: string;
  apiSecret?: string;
  model: string;
}

export interface ImageProviderOption {
  id: ImageProviderId;
  label: string;
  /** `null` when the provider is not set up in Settings yet. */
  config: ImageProviderConfig | null;
}

export type ScreenshotGenerationPayload = Omit<
  GenerateScreenshotRequest,
  "apiKey" | "model"
>;

const PREFERENCE_KEY = "image_generation_provider";

const LABELS: Record<ImageProviderId, string> = {
  wiro: "Wiro AI",
  gemini: "Gemini",
};

function getGeminiConfig(): ImageProviderConfig | null {
  const settings = getGeminiSettings();
  if (!settings?.verified || !settings.imageModel) return null;
  return {
    id: "gemini",
    label: LABELS.gemini,
    apiKey: settings.apiKey,
    model: settings.imageModel,
  };
}

function getWiroConfig(): ImageProviderConfig | null {
  const settings = getWiroSettings();
  if (!settings?.verified || !settings.imageModel) return null;
  return {
    id: "wiro",
    label: LABELS.wiro,
    apiKey: settings.apiKey,
    apiSecret: settings.apiSecret,
    model: settings.imageModel,
  };
}

export function getImageProviderOptions(): ImageProviderOption[] {
  return [
    { id: "wiro", label: LABELS.wiro, config: getWiroConfig() },
    { id: "gemini", label: LABELS.gemini, config: getGeminiConfig() },
  ];
}

export function getPreferredImageProviderId(): ImageProviderId | null {
  if (typeof window === "undefined") return null;
  try {
    const value = localStorage.getItem(PREFERENCE_KEY);
    return value === "gemini" || value === "wiro" ? value : null;
  } catch {
    return null;
  }
}

export function savePreferredImageProviderId(id: ImageProviderId): void {
  try {
    localStorage.setItem(PREFERENCE_KEY, id);
  } catch {
    // The preference is a convenience; generation works without it.
  }
}

/**
 * Resolves which provider to use: the explicit pick if it is configured,
 * else the last one the user picked, else whichever one is configured.
 */
export function resolveImageProvider(
  options: ImageProviderOption[],
  selectedId: ImageProviderId | null
): ImageProviderConfig | null {
  const configured = options
    .map((option) => option.config)
    .filter((config): config is ImageProviderConfig => config !== null);

  const preferredId = getPreferredImageProviderId();
  return (
    configured.find((config) => config.id === selectedId) ??
    configured.find((config) => config.id === preferredId) ??
    configured[0] ??
    null
  );
}

export async function generateScreenshotWithProvider(
  provider: ImageProviderConfig,
  request: ScreenshotGenerationPayload
): Promise<{ imageBase64: string; mimeType: string }> {
  const payload = {
    ...request,
    // A prompt edited for this run wins over the one saved in Settings.
    promptTemplate: request.promptTemplate?.trim()
      ? request.promptTemplate
      : getPromptOverride(
          screenshotPromptId(request.sourceLocale, request.targetLocale)
        ),
  };

  if (provider.id === "wiro") {
    return generateWiroScreenshotFromApi({
      ...payload,
      apiKey: provider.apiKey,
      apiSecret: provider.apiSecret,
      model: provider.model,
    });
  }

  return generateScreenshotFromApi({
    ...payload,
    apiKey: provider.apiKey,
    model: provider.model,
  });
}
