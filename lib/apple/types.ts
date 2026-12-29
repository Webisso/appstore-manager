export interface AppleCredentials {
  issuerId: string;
  keyId: string;
  privateKey: string;
  label?: string;
}

export interface JsonApiResource<T = Record<string, unknown>> {
  type: string;
  id: string;
  attributes?: T;
  relationships?: Record<
    string,
    {
      data?: JsonApiResourceIdentifier | JsonApiResourceIdentifier[] | null;
    }
  >;
}

export interface JsonApiResourceIdentifier {
  type: string;
  id: string;
}

export interface JsonApiResponse<T = Record<string, unknown>> {
  data: JsonApiResource<T> | JsonApiResource<T>[];
  included?: JsonApiResource[];
  links?: Record<string, string>;
  meta?: Record<string, unknown>;
}

export interface AppAttributes {
  name?: string;
  bundleId?: string;
  primaryLocale?: string;
  sku?: string;
}

export interface AppStoreVersionAttributes {
  versionString?: string;
  appStoreState?: string;
  platform?: string;
  createdDate?: string;
}

export interface AppInfoLocalizationAttributes {
  locale?: string;
  name?: string;
  subtitle?: string;
  privacyPolicyUrl?: string;
  privacyPolicyText?: string;
}

export interface AppStoreVersionLocalizationAttributes {
  locale?: string;
  name?: string;
  subtitle?: string;
  description?: string;
  keywords?: string;
  whatsNew?: string;
  promotionalText?: string;
  supportUrl?: string;
  marketingUrl?: string;
}

export interface IconAssetToken {
  width?: number;
  height?: number;
  templateUrl?: string;
}

export interface BuildAttributes {
  version?: string;
  uploadedDate?: string;
  processingState?: string;
  iconAssetToken?: IconAssetToken;
}

export interface BuildIconAttributes {
  iconAssetType?: string;
  iconAssetToken?: IconAssetToken;
}

export interface AppSummary {
  id: string;
  name: string;
  bundleId: string;
  primaryLocale?: string;
  iconUrl?: string;
  /** True when the app has a Game Center detail configured in App Store Connect. */
  gameCenterEnabled?: boolean;
}

export interface AppDetail {
  id: string;
  name: string;
  bundleId: string;
  primaryLocale?: string;
  sku?: string;
  gameCenterEnabled?: boolean;
  version?: {
    id: string;
    versionString: string;
    appStoreState?: string;
    /** What's New is only for updates — not the initial App Store release. */
    canEditWhatsNew?: boolean;
  };
  localizations: LocalizationDetail[];
}

export interface GameCenterDetailSummary {
  id: string;
  achievementEnabled?: boolean;
  challengeEnabled?: boolean;
  arcadeEnabled?: boolean;
}

export interface GameCenterAchievementLocalization {
  id?: string;
  locale: string;
  name: string;
  beforeEarnedDescription: string;
  afterEarnedDescription: string;
  /** Set for every image Apple knows about, including unfinished uploads. */
  imageId?: string;
  /** False when there is no image or its upload never finished. */
  hasImage?: boolean;
}

export interface GameCenterAchievementSummary {
  id: string;
  referenceName: string;
  vendorIdentifier: string;
  points: number;
  showBeforeEarned: boolean;
  repeatable: boolean;
  archived?: boolean;
  localizations: GameCenterAchievementLocalization[];
}

export interface GameCenterAchievementsPayload {
  gameCenterDetail: GameCenterDetailSummary | null;
  achievements: GameCenterAchievementSummary[];
}

/** JSON import format for Game Center achievements. */
export interface GameCenterAchievementImportFile {
  version: 1;
  achievements: GameCenterAchievementImportItem[];
}

export interface GameCenterAchievementImportItem {
  referenceName: string;
  vendorIdentifier: string;
  points: number;
  showBeforeEarned?: boolean;
  repeatable?: boolean;
  localizations: Array<{
    locale: string;
    name: string;
    beforeEarnedDescription: string;
    afterEarnedDescription: string;
  }>;
}

export type GameCenterImportPreviewStatus = "create" | "complete" | "skip";

export interface GameCenterImportPreviewItem {
  referenceName: string;
  vendorIdentifier: string;
  points: number;
  showBeforeEarned: boolean;
  repeatable: boolean;
  localizations: GameCenterAchievementImportItem["localizations"];
  status: GameCenterImportPreviewStatus;
  reason?: string;
}

export interface LocalizationDetail {
  locale: string;
  appInfoLocalizationId?: string;
  versionLocalizationId?: string;
  name?: string;
  subtitle?: string;
  description?: string;
  keywords?: string;
  whatsNew?: string;
  privacyPolicyUrl?: string;
  supportUrl?: string;
  marketingUrl?: string;
}

export interface LocalizationSavePayload {
  locale: string;
  appInfoLocalizationId?: string;
  versionLocalizationId?: string;
  name?: string;
  subtitle?: string;
  privacyPolicyUrl?: string;
  description?: string;
  keywords?: string;
  whatsNew?: string;
  supportUrl?: string;
  marketingUrl?: string;
  /** When false, whatsNew is omitted from save requests. */
  includeWhatsNew?: boolean;
}

export interface ImageAsset {
  width?: number;
  height?: number;
  templateUrl?: string;
}

export interface AppScreenshotAttributes {
  fileName?: string;
  imageAsset?: ImageAsset;
  assetDeliveryState?: string;
}

export interface AppScreenshotSetAttributes {
  screenshotDisplayType?: string;
}

export type ScreenshotDeviceCategory = "iphone" | "ipad" | "other";

export interface AppScreenshotDetail {
  id: string;
  fileName?: string;
  imageUrl?: string;
  width?: number;
  height?: number;
  assetDeliveryState?: string;
}

export interface AppScreenshotSetDetail {
  id: string;
  displayType: string;
  displayLabel: string;
  deviceCategory: ScreenshotDeviceCategory;
  screenshots: AppScreenshotDetail[];
}

export interface LocalizationScreenshots {
  versionLocalizationId: string;
  sets: AppScreenshotSetDetail[];
}

export interface AppleApiError {
  errors?: Array<{
    status: string;
    code: string;
    title: string;
    detail: string;
  }>;
}
