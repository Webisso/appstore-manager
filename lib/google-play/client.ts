import {
  getGoogleAccessToken,
  parseServiceAccountJson,
  PLAY_REPORTING_SCOPE,
} from "./auth";
import type { GooglePlayCredentials } from "./types";

export class GooglePlayClientError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "GooglePlayClientError";
    this.status = status;
  }
}

export async function playFetch<T>(
  credentials: GooglePlayCredentials,
  url: string,
  options: { searchParams?: Record<string, string | number | undefined> } = {}
): Promise<T> {
  const serviceAccount = parseServiceAccountJson(credentials.serviceAccountJson);
  const accessToken = await getGoogleAccessToken(serviceAccount, [
    PLAY_REPORTING_SCOPE,
  ]);

  const requestUrl = new URL(url);
  if (options.searchParams) {
    for (const [key, value] of Object.entries(options.searchParams)) {
      if (value !== undefined && value !== "") {
        requestUrl.searchParams.set(key, String(value));
      }
    }
  }

  const response = await fetch(requestUrl.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });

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
    throw new GooglePlayClientError(
      detail || "Google Play API request failed.",
      response.status
    );
  }

  return (await response.json()) as T;
}
