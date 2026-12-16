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
const PLAY_STAGE_TIMEOUT_MS = 15 * 60_000;

async function playTransferPost(
  packageName: string,
  body: Record<string, unknown>,
  timeoutMs?: number
): Promise<Response> {
  return fetchWithTimeout(
    apiPath(`/api/google-play/apps/${encodeURIComponent(packageName)}/transfer`),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(playRequestBody(body)),
    },
    timeoutMs
  );
}

async function readPlayTransfer<T>(response: Response): Promise<T> {
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Request failed.");
  return data as T;
}

export async function startPlayTransferFromApi(
  packageName: string
): Promise<{ editId: string }> {
  return readPlayTransfer(await playTransferPost(packageName, { action: "start" }));
}

/**
 * Never throws: the caller needs to know whether a failed locale was already
 * partly written. A lost connection counts as written, since it may have been.
 */
export async function stagePlayTransferFromApi(
  packageName: string,
  editId: string,
  item: import("@/lib/google-play/transfer").TransferItem,
  phoneFit: import("@/lib/google-play/transfer").PhoneFit
): Promise<{ images: number } | { error: string; touched: boolean }> {
  try {
    const response = await playTransferPost(
      packageName,
      { action: "stage", editId, item, phoneFit },
      PLAY_STAGE_TIMEOUT_MS
    );
    const data = await response.json();
    if (response.ok) return { images: data.images };
    return {
      error: data.error ?? "Transfer failed.",
      touched: data.touched ?? true,
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Transfer failed.",
      touched: true,
    };
  }
}

export async function publishPlayTransferFromApi(
  packageName: string,
  editId: string
): Promise<{ needsManualReview: boolean }> {
  return readPlayTransfer(
    await playTransferPost(packageName, { action: "publish", editId })
  );
}

export async function discardPlayTransferFromApi(
  packageName: string,
  editId: string
): Promise<void> {
  await readPlayTransfer(
    await playTransferPost(packageName, { action: "discard", editId })
  );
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
