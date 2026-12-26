import type { LocalizationDetail } from "@/lib/apple/types";
import {
  downloadStoreImageFromApi,
  fetchLocalizationScreenshotsFromApi,
  fetchPlayScreenshotsFromApi,
  getStoredCredentials,
  replacePlayScreenshotFromApi,
  replaceScreenshotFromApi,
} from "@/lib/credentials";
import {
  PLAY_SCREENSHOT_TYPES,
  type PlayScreenshotType,
  type PlayStoreDetail,
} from "@/lib/google-play/types";

export interface FastEditImage {
  key: string;
  url: string;
}

/** One device size with its screenshots in store order. */
export interface FastEditSet {
  id: string;
  label: string;
  images: FastEditImage[];
}

/** The screenshot to replace in one locale. */
export interface FastEditTarget {
  locale: string;
  image: FastEditImage;
  /** Store-specific address of the set the image is in. */
  setRef: string;
}

export type FastEditSaveResult =
  | { needsManualReview: boolean }
  | { reviewInProgress: true };

/** What Fast Edit needs from a store. */
export interface FastEditStore {
  name: string;
  sourceLocale: string;
  /** Locales that can be saved at the same time. */
  concurrency: number;
  loadSourceSets(): Promise<FastEditSet[]>;
  /** The image at `index` of the same device size in every locale. */
  loadTargets(
    setId: string,
    index: number
  ): Promise<{ targets: FastEditTarget[]; missing: string[] }>;
  downloadImage(url: string): Promise<Blob>;
  replace(
    target: FastEditTarget,
    index: number,
    overlayBase64: string,
    replaceReview: boolean
  ): Promise<FastEditSaveResult>;
}

const APPLE_CONCURRENCY = 3;

function requireAppleCredentials() {
  const credentials = getStoredCredentials();
  if (!credentials) throw new Error("Apple credentials not found.");
  return credentials;
}

export function createAppleFastEditStore(
  appId: string,
  localizations: LocalizationDetail[],
  primaryLocale: string | undefined
): FastEditStore {
  const locales = localizations.filter((loc) => loc.versionLocalizationId);
  const source =
    locales.find((loc) => loc.locale === primaryLocale) ?? locales[0];

  const loadSets = async (versionLocalizationId: string) => {
    const { screenshots } = await fetchLocalizationScreenshotsFromApi(
      requireAppleCredentials(),
      appId,
      versionLocalizationId
    );
    return screenshots.sets;
  };

  return {
    name: "App Store",
    sourceLocale: source?.locale ?? "",
    concurrency: APPLE_CONCURRENCY,

    async loadSourceSets() {
      if (!source) return [];
      const sets = await loadSets(source.versionLocalizationId!);
      return sets
        .filter((set) => set.screenshots.length > 0)
        .map((set) => ({
          id: set.displayType,
          label: set.displayLabel,
          images: set.screenshots.map((shot) => ({
            key: shot.id,
            url: shot.imageUrl!,
          })),
        }));
    },

    async loadTargets(setId, index) {
      const found = new Map<string, FastEditTarget>();
      const queue = [...locales];
      const worker = async () => {
        for (let loc = queue.shift(); loc; loc = queue.shift()) {
          const sets = await loadSets(loc.versionLocalizationId!);
          const set = sets.find((item) => item.displayType === setId);
          const shot = set?.screenshots[index];
          if (set && shot?.imageUrl) {
            found.set(loc.locale, {
              locale: loc.locale,
              setRef: set.id,
              image: { key: shot.id, url: shot.imageUrl },
            });
          }
        }
      };
      await Promise.all(Array.from({ length: APPLE_CONCURRENCY }, worker));
      return splitByLocale(
        locales.map((loc) => loc.locale),
        source?.locale,
        found
      );
    },

    downloadImage: (url) => downloadStoreImageFromApi("apple", url),

    async replace(target, _index, overlayBase64) {
      await replaceScreenshotFromApi(requireAppleCredentials(), appId, {
        setId: target.setRef,
        screenshotId: target.image.key,
        overlayBase64,
      });
      return { needsManualReview: false };
    },
  };
}

const PLAY_TYPE_LABELS: Record<PlayScreenshotType, string> = {
  phoneScreenshots: "Phone",
  sevenInchScreenshots: '7" tablet',
  tenInchScreenshots: '10" tablet',
};

export function createPlayFastEditStore(
  detail: Pick<PlayStoreDetail, "packageName" | "defaultLanguage" | "listings">
): FastEditStore {
  const { packageName } = detail;
  const languages = detail.listings.map((listing) => listing.language);
  const source =
    languages.find(
      (language) =>
        language.toLowerCase() === detail.defaultLanguage.toLowerCase()
    ) ?? languages[0];

  return {
    name: "Google Play",
    sourceLocale: source ?? "",
    // Saving one language invalidates every other open edit of the app.
    concurrency: 1,

    async loadSourceSets() {
      if (!source) return [];
      const { screenshots } = await fetchPlayScreenshotsFromApi(packageName, [
        source,
      ]);
      return PLAY_SCREENSHOT_TYPES.map((type) => ({
        id: type,
        label: PLAY_TYPE_LABELS[type],
        images: screenshots[source]?.[type] ?? [],
      })).filter((set) => set.images.length > 0);
    },

    async loadTargets(setId, index) {
      const type = setId as PlayScreenshotType;
      const { screenshots } = await fetchPlayScreenshotsFromApi(
        packageName,
        languages,
        [type]
      );
      const found = new Map<string, FastEditTarget>();
      for (const locale of languages) {
        const image = screenshots[locale]?.[type]?.[index];
        if (image) found.set(locale, { locale, setRef: type, image });
      }
      return splitByLocale(languages, source, found);
    },

    downloadImage: (url) => downloadStoreImageFromApi("google-play", url),

    replace: (target, index, overlayBase64, replaceReview) =>
      replacePlayScreenshotFromApi(packageName, {
        language: target.locale,
        imageType: target.setRef,
        index,
        key: target.image.key,
        overlayBase64,
        replaceReview,
      }),
  };
}

/** Source locale first, the rest in store order. */
function splitByLocale(
  locales: string[],
  source: string | undefined,
  found: Map<string, FastEditTarget>
) {
  const ordered = [...locales].sort(
    (a, b) => Number(b === source) - Number(a === source)
  );
  return {
    targets: ordered.flatMap((locale) => found.get(locale) ?? []),
    missing: ordered.filter((locale) => !found.has(locale)),
  };
}
