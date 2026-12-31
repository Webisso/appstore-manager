import type { AppleCredentials } from "@/lib/apple/types";
import type { GooglePlayCredentials } from "@/lib/google-play/types";
import { apiPath } from "@/lib/api-path";
import { fetchWithTimeout } from "@/lib/async-timeout";
import { SAVE_LOCALIZATION_TIMEOUT_MS } from "@/lib/gemini/timeouts";
import { getGooglePlaySettings } from "@/lib/google-play/settings";

const STORAGE_KEY = "asc_credentials";

export function getStoredCredentials(): AppleCredentials | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AppleCredentials;
    if (!parsed.issuerId || !parsed.keyId || !parsed.privateKey) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveCredentials(credentials: AppleCredentials): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(credentials));
}

export function clearCredentials(): void {
  localStorage.removeItem(STORAGE_KEY);
}

export function hasCredentials(): boolean {
  return getStoredCredentials() !== null;
}

export function hasAnyPlatformCredentials(): boolean {
  return hasCredentials() || Boolean(getGooglePlaySettings()?.verified);
}

export function buildPlatformRequestBody(): Record<string, string> {
  const body: Record<string, string> = {};
  const apple = getStoredCredentials();
  const play = getGooglePlaySettings();

  if (apple) {
    body.issuerId = apple.issuerId;
    body.keyId = apple.keyId;
    body.privateKey = apple.privateKey;
    if (apple.label) body.label = apple.label;
  }

  if (play?.serviceAccountJson) {
    body.serviceAccountJson = play.serviceAccountJson;
    if (play.label) body.playLabel = play.label;
  }

  return body;
}

export async function apiPost<T>(
  path: string,
  body: AppleCredentials | (AppleCredentials & Record<string, unknown>) | Record<string, unknown>,
  timeoutMs = SAVE_LOCALIZATION_TIMEOUT_MS
): Promise<T> {
  const response = await fetchWithTimeout(
    apiPath(path),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    timeoutMs
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error ?? "Request failed.");
  }

  return data as T;
}

export async function testConnection(
  credentials: AppleCredentials
): Promise<{ success: true; appCount: number }> {
  return apiPost("/api/apple/test", credentials);
}

export async function fetchAppsFromApi(
  credentials: AppleCredentials
): Promise<{ apps: import("@/lib/apple/types").AppSummary[] }> {
  return apiPost("/api/apple/apps", credentials);
}

export async function fetchUnifiedAppsFromApi(): Promise<{
  apps: import("@/lib/apps/types").UnifiedAppSummary[];
}> {
  const body = buildPlatformRequestBody();
  if (!body.issuerId && !body.serviceAccountJson) {
    throw new Error("Connect Apple or Google Play in Settings first.");
  }
  return apiPost("/api/apps", body);
}

export async function lookupUnifiedAppFromApi(
  bundleId: string
): Promise<{ app: import("@/lib/apps/types").UnifiedAppLookup }> {
  const body = buildPlatformRequestBody();
  return apiPost(`/api/apps/${encodeURIComponent(bundleId)}`, {
    ...body,
    bundleId,
  });
}

export async function fetchAppDetailFromApi(
  credentials: AppleCredentials,
  appId: string
): Promise<{ app: import("@/lib/apple/types").AppDetail }> {
  return apiPost(`/api/apple/apps/${appId}`, { ...credentials, appId });
}

export async function saveLocalizationFromApi(
  credentials: AppleCredentials,
  appId: string,
  versionId: string | undefined,
  localization: import("@/lib/apple/types").LocalizationSavePayload
): Promise<{ localization: import("@/lib/apple/types").LocalizationDetail }> {
  return apiPost(`/api/apple/apps/${appId}/localizations`, {
    ...credentials,
    versionId,
    localization,
  });
}

export async function importPrivacyPolicyFromApi(
  credentials: AppleCredentials,
  appId: string,
  payload: {
    appInfoLocalizationId: string;
    locale: string;
    privacyPolicyUrl: string;
  }
): Promise<{ locale: string; privacyPolicyUrl: string; appInfoLocalizationId: string }> {
  return apiPost(`/api/apple/apps/${appId}/import/privacy-policy`, {
    ...credentials,
    ...payload,
  });
}

export async function importVersionUrlsFromApi(
  credentials: AppleCredentials,
  appId: string,
  payload: {
    versionLocalizationId: string;
    locale: string;
    supportUrl: string;
    marketingUrl: string;
  }
): Promise<{
  locale: string;
  supportUrl: string;
  marketingUrl: string;
  versionLocalizationId: string;
}> {
  return apiPost(`/api/apple/apps/${appId}/import/urls`, {
    ...credentials,
    ...payload,
  });
}

export async function importWhatsNewFromApi(
  credentials: AppleCredentials,
  appId: string,
  payload: {
    versionLocalizationId?: string;
    versionId?: string;
    locale: string;
    whatsNew: string;
  }
): Promise<{
  locale: string;
  whatsNew: string;
  versionLocalizationId: string;
}> {
  return apiPost(`/api/apple/apps/${appId}/import/whats-new`, {
    ...credentials,
    ...payload,
  });
}

export async function fetchLocalizationScreenshotsFromApi(
  credentials: AppleCredentials,
  appId: string,
  versionLocalizationId: string
): Promise<{ screenshots: import("@/lib/apple/types").LocalizationScreenshots }> {
  const { SCREENSHOTS_FETCH_TIMEOUT_MS } = await import("@/lib/gemini/timeouts");
  return apiPost(
    `/api/apple/apps/${appId}/screenshots`,
    { ...credentials, versionLocalizationId },
    SCREENSHOTS_FETCH_TIMEOUT_MS
  );
}

export async function uploadScreenshotFromApi(
  credentials: AppleCredentials,
  appId: string,
  payload: {
    versionLocalizationId: string;
    displayType: string;
    fileName: string;
    imageBase64: string;
    mimeType: string;
    preserveOriginal?: boolean;
  }
): Promise<{ screenshotId: string; setId: string }> {
  const { SCREENSHOT_UPLOAD_TIMEOUT_MS } = await import("@/lib/gemini/timeouts");
  return apiPost(
    `/api/apple/apps/${appId}/screenshots/upload`,
    { ...credentials, ...payload },
    SCREENSHOT_UPLOAD_TIMEOUT_MS
  );
}

export async function deleteScreenshotsFromApi(
  credentials: AppleCredentials,
  appId: string,
  screenshotIds: string[]
): Promise<{ deleted: number }> {
  const { SCREENSHOT_UPLOAD_TIMEOUT_MS } = await import("@/lib/gemini/timeouts");
  return apiPost(
    `/api/apple/apps/${appId}/screenshots/delete`,
    { ...credentials, screenshotIds },
    SCREENSHOT_UPLOAD_TIMEOUT_MS
  );
}

export async function fetchGameCenterAchievementsFromApi(
  credentials: AppleCredentials,
  appId: string
): Promise<import("@/lib/apple/types").GameCenterAchievementsPayload> {
  return apiPost(`/api/apple/apps/${appId}/game-center/achievements`, {
    ...credentials,
    appId,
  });
}

export async function importGameCenterAchievementsFromApi(
  credentials: AppleCredentials,
  appId: string,
  importFile: import("@/lib/apple/types").GameCenterAchievementImportFile
): Promise<{
  results: import("@/lib/apple/game-center").ImportAchievementResult[];
}> {
  return apiPost(`/api/apple/apps/${appId}/game-center/import`, {
    ...credentials,
    appId,
    importFile,
  });
}

export async function uploadAchievementImagesFromApi(
  credentials: AppleCredentials,
  appId: string,
  payload: { achievementId: string; fileName: string; imageBase64: string }
): Promise<import("@/lib/apple/game-center-images").AchievementImagesResult> {
  const { SCREENSHOT_UPLOAD_TIMEOUT_MS } = await import("@/lib/gemini/timeouts");
  return apiPost(
    `/api/apple/apps/${appId}/game-center/images`,
    { ...credentials, ...payload },
    SCREENSHOT_UPLOAD_TIMEOUT_MS
  );
}

function playRequestBody(
  extra?: Record<string, unknown>
): Record<string, unknown> {
  const play = getGooglePlaySettings();
  if (!play?.serviceAccountJson) {
    throw new Error("Connect Google Play in Settings first.");
  }
  return {
    serviceAccountJson: play.serviceAccountJson,
    ...(play.label ? { label: play.label } : {}),
    ...extra,
  };
}

export async function fetchPlayStoreDetailFromApi(
  packageName: string
): Promise<{ detail: import("@/lib/google-play/types").PlayStoreDetail }> {
  return apiPost(
    `/api/google-play/apps/${encodeURIComponent(packageName)}/listings`,
    playRequestBody({ packageName })
  );
}

export async function savePlayStoreListingFromApi(
  packageName: string,
  listing: import("@/lib/google-play/types").PlayStoreListingSavePayload
): Promise<{ listing: import("@/lib/google-play/types").PlayStoreListing }> {
  return apiPost(
    `/api/google-play/apps/${encodeURIComponent(packageName)}/listings/save`,
    playRequestBody({ packageName, listing })
  );
}

/** Uploading one locale can mean 8 phone and 2 × 8 tablet images in a row. */
const PLAY_TRANSFER_TIMEOUT_MS = 20 * 60_000;

/** Uploads one language and saves it on Google Play. */
export async function transferPlayLocaleFromApi(
  packageName: string,
  item: import("@/lib/google-play/transfer").TransferItem,
  options: {
    phoneFit: import("@/lib/google-play/transfer").PhoneFit;
    replaceReview: boolean;
  }
): Promise<
  | { images: number; needsManualReview: boolean }
  | { reviewInProgress: true }
> {
  const response = await fetchWithTimeout(
    apiPath(`/api/google-play/apps/${encodeURIComponent(packageName)}/transfer`),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(playRequestBody({ item, ...options })),
    },
    PLAY_TRANSFER_TIMEOUT_MS
  );
  const data = await response.json();
  if (data.reviewInProgress) return { reviewInProgress: true };
  if (!response.ok) throw new Error(data.error ?? "Transfer failed.");
  return data as { images: number; needsManualReview: boolean };
}

/** Converted image as an object URL; the caller revokes it. */
export async function previewPlayImageFromApi(
  url: string,
  kind: import("@/lib/google-play/transfer").PlayImageKind,
  phoneFit: import("@/lib/google-play/transfer").PhoneFit
): Promise<{ url: string; size: string }> {
  const response = await fetchWithTimeout(apiPath("/api/image/play-screenshot"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, kind, phoneFit }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error ?? "Preview failed.");
  }
  return {
    url: URL.createObjectURL(await response.blob()),
    size: response.headers.get("X-Image-Size") ?? "",
  };
}

/** Apple processes each image before it can take the old one's place. */
const REPLACE_SCREENSHOT_TIMEOUT_MS = 8 * 60_000;

/** Paints over one App Store screenshot and keeps its position. */
export async function replaceScreenshotFromApi(
  credentials: AppleCredentials,
  appId: string,
  payload: { setId: string; screenshotId: string; overlayBase64: string }
): Promise<{ screenshotId: string }> {
  return apiPost(
    `/api/apple/apps/${appId}/screenshots/replace`,
    { ...credentials, ...payload },
    REPLACE_SCREENSHOT_TIMEOUT_MS
  );
}

export async function fetchPlayScreenshotsFromApi(
  packageName: string,
  languages: string[],
  imageTypes?: import("@/lib/google-play/types").PlayScreenshotType[]
): Promise<{
  screenshots: Record<
    string,
    Partial<
      Record<
        import("@/lib/google-play/types").PlayScreenshotType,
        import("@/lib/google-play/types").PlayScreenshot[]
      >
    >
  >;
}> {
  return apiPost(
    `/api/google-play/apps/${encodeURIComponent(packageName)}/screenshots`,
    playRequestBody({ languages, imageTypes }),
    REPLACE_SCREENSHOT_TIMEOUT_MS
  );
}

/** Paints over one Google Play screenshot and keeps its position. */
export async function replacePlayScreenshotFromApi(
  packageName: string,
  payload: {
    language: string;
    imageType: string;
    index: number;
    key: string;
    overlayBase64: string;
    replaceReview: boolean;
  }
): Promise<{ needsManualReview: boolean } | { reviewInProgress: true }> {
  const response = await fetchWithTimeout(
    apiPath(
      `/api/google-play/apps/${encodeURIComponent(packageName)}/screenshots/replace`
    ),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(playRequestBody(payload)),
    },
    PLAY_TRANSFER_TIMEOUT_MS
  );
  const data = await response.json();
  if (data.reviewInProgress) return { reviewInProgress: true };
  if (!response.ok) throw new Error(data.error ?? "Failed to replace screenshot.");
  return data as { needsManualReview: boolean };
}

/** Store image bytes through our server; the stores' CDNs send no CORS headers. */
export async function downloadStoreImageFromApi(
  store: "apple" | "google-play",
  url: string
): Promise<Blob> {
  const response = await fetchWithTimeout(
    apiPath(`/api/${store}/screenshot-asset`),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    }
  );
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error ?? "Failed to download image.");
  }
  return response.blob();
}

export async function fetchPlayAchievementsFromApi(
  applicationId: string
): Promise<{
  achievements: import("@/lib/google-play/achievement-transfer").PlayAchievementSummary[];
}> {
  return apiPost(
    `/api/google-play/games/${encodeURIComponent(applicationId)}/achievements`,
    playRequestBody()
  );
}

/** Creates one draft achievement; resolves to the ID Google Play gave it. */
export async function createPlayAchievementFromApi(
  applicationId: string,
  draft: import("@/lib/google-play/achievement-transfer").PlayAchievementDraft
): Promise<{ id: string }> {
  return apiPost(
    `/api/google-play/games/${encodeURIComponent(applicationId)}/achievements/create`,
    playRequestBody({ draft })
  );
}
