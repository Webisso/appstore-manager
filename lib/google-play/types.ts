export interface GooglePlayCredentials {
  /** Full service account JSON key file content. */
  serviceAccountJson: string;
  label?: string;
  verified?: boolean;
}

export interface GooglePlayServiceAccount {
  client_email: string;
  private_key: string;
  project_id?: string;
}

export interface PlayAppSummary {
  packageName: string;
  displayName: string;
}

export interface PlayStoreListing {
  language: string;
  title: string;
  shortDescription: string;
  fullDescription: string;
  video?: string;
}

export interface PlayStoreDetail {
  packageName: string;
  defaultLanguage: string;
  contactEmail?: string;
  contactWebsite?: string;
  contactPhone?: string;
  listings: PlayStoreListing[];
}

export interface PlayStoreListingSavePayload {
  language: string;
  title: string;
  shortDescription: string;
  fullDescription: string;
  video?: string;
}

export const PLAY_SCREENSHOT_TYPES = [
  "phoneScreenshots",
  "sevenInchScreenshots",
  "tenInchScreenshots",
] as const;

export type PlayScreenshotType = (typeof PLAY_SCREENSHOT_TYPES)[number];

export interface PlayScreenshot {
  id: string;
  /** Changes whenever the image does. */
  key: string;
  url: string;
}
