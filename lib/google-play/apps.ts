import { playFetch } from "./client";
import type { GooglePlayCredentials, PlayAppSummary } from "./types";

interface ReportingAppsSearchResponse {
  apps?: Array<{
    packageName?: string;
    displayName?: string;
  }>;
  nextPageToken?: string;
}

export async function testGooglePlayConnection(
  credentials: GooglePlayCredentials
): Promise<{ success: true; appCount: number }> {
  const apps = await fetchPlayApps(credentials);
  return { success: true, appCount: apps.length };
}

export async function fetchPlayApps(
  credentials: GooglePlayCredentials
): Promise<PlayAppSummary[]> {
  const all: PlayAppSummary[] = [];
  let pageToken: string | undefined;

  do {
    const response = await playFetch<ReportingAppsSearchResponse>(
      credentials,
      "https://playdeveloperreporting.googleapis.com/v1beta1/apps:search",
      {
        searchParams: {
          pageSize: 200,
          pageToken,
        },
      }
    );

    const page =
      response.apps
        ?.filter((app) => app.packageName && app.displayName)
        .map((app) => ({
          packageName: app.packageName!,
          displayName: app.displayName!,
        })) ?? [];

    all.push(...page);
    pageToken = response.nextPageToken;
  } while (pageToken);

  return all.sort((a, b) => a.displayName.localeCompare(b.displayName));
}
