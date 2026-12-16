import {
  getGoogleAccessToken,
  parseServiceAccountJson,
  PLAY_PUBLISHER_SCOPE,
} from "./auth";
import { fetchWithTimeout } from "@/lib/async-timeout";
import type { GooglePlayCredentials } from "./types";

const REQUEST_TIMEOUT_MS = 3 * 60_000;

export const PLAY_PUBLISHER_BASE =
  "https://androidpublisher.googleapis.com/androidpublisher/v3";

export class GooglePlayPublisherError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "GooglePlayPublisherError";
    this.status = status;
  }
}

export interface PublisherFetchOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /** Raw media upload; sent as-is instead of the JSON `body`. */
  media?: { data: Buffer; contentType: string };
  searchParams?: Record<string, string | number | undefined>;
}

export async function publisherFetch<T>(
  credentials: GooglePlayCredentials,
  path: string,
  options: PublisherFetchOptions = {}
): Promise<T> {
  const serviceAccount = parseServiceAccountJson(credentials.serviceAccountJson);
  const accessToken = await getGoogleAccessToken(serviceAccount, [
    PLAY_PUBLISHER_SCOPE,
  ]);

  const url = new URL(
    path.startsWith("http")
      ? path
      : `${PLAY_PUBLISHER_BASE}${path.startsWith("/") ? path : `/${path}`}`
  );

  if (options.searchParams) {
    for (const [key, value] of Object.entries(options.searchParams)) {
      if (value !== undefined && value !== "") {
        url.searchParams.set(key, String(value));
      }
    }
  }

  const response = await fetchWithTimeout(url.toString(), {
    method: options.method ?? "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": options.media?.contentType ?? "application/json",
    },
    body: options.media
      ? new Uint8Array(options.media.data)
      : options.body !== undefined
        ? JSON.stringify(options.body)
        : undefined,
    cache: "no-store",
  }, REQUEST_TIMEOUT_MS);

  if (!response.ok) {
    let detail = response.statusText;
    try {
      const body = (await response.json()) as {
        error?: { message?: string };
      };
      detail = body.error?.message ?? detail;
    } catch {
      // ignore parse errors
    }
    throw new GooglePlayPublisherError(
      detail || "Google Play Publisher API request failed.",
      response.status
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  if (!text) {
    return undefined as T;
  }

  return JSON.parse(text) as T;
}
